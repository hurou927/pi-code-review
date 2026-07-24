#!/usr/bin/env node

import { AuthStorage, ModelRegistry } from "@mariozechner/pi-coding-agent";
import { runAgentSession } from "./lib/agent-runner.js";
import { parseArgs } from "./lib/cli.js";
import {
  applyReviewRules,
  buildCoverage,
  buildReviewReport,
  explainCoverageGaps,
  mergeReviewerPayloadsFallback,
  renderCommentsFromPayload,
  renderSummaryMarkdown,
  reviewPayloadFromStructuredPayload,
} from "./lib/comments.js";
import { createDifitCommandArtifacts, writeJson, writeText } from "./lib/files.js";
import { createDebugWriter, log, stepLog } from "./lib/logging.js";
import { buildMergePrompt, buildReviewerPrompt, summarizeMergeInput } from "./lib/prompts.js";
import {
  resolveReviewConfigFile,
  loadReviewConfiguration,
  loadReviewDocument,
  resolvePerspectives,
} from "./lib/review-config.js";
import { buildReviewPayloadSchema } from "./lib/review-schema.js";
import { createOutputDir, ensureGitRepository, getTargetCwd, resolveOpenAIModel } from "./lib/repo.js";
import { createMergeStructuredTool, createReviewerStructuredTool } from "./lib/structured-tools.js";
import {
  REVIEW_TOOLS,
  type PerspectiveDefinition,
  type ReviewConfiguration,
  type ReviewDocument,
  type ReviewPayload,
  type ReviewerResult,
} from "./lib/types.js";

interface ReviewerTask {
  reviewerId: number;
  perspective: PerspectiveDefinition;
  runIndex: number;
}

function sessionLabelForTask(task: ReviewerTask): string {
  return `review-${task.perspective.id}-${String(task.runIndex).padStart(2, "0")}`;
}

async function runWithConcurrency<T, TResult>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<TResult>,
): Promise<Array<PromiseSettledResult<TResult>>> {
  const settled: Array<PromiseSettledResult<TResult>> = new Array(items.length);
  let nextIndex = 0;

  async function consume(): Promise<void> {
    while (true) {
      const currentIndex = nextIndex;
      nextIndex += 1;
      if (currentIndex >= items.length) {
        return;
      }

      try {
        settled[currentIndex] = {
          status: "fulfilled",
          value: await worker(items[currentIndex]),
        };
      } catch (error) {
        settled[currentIndex] = {
          status: "rejected",
          reason: error,
        };
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, () => consume()),
  );

  return settled;
}

async function runReviewer(params: {
  task: ReviewerTask;
  repoRoot: string;
  reviewConfig: ReviewConfiguration;
  model: any;
  authStorage: AuthStorage;
  modelRegistry: ModelRegistry;
  outputDir: string;
  baseRef: string;
  debugWriter: ReturnType<typeof createDebugWriter>;
  document?: ReviewDocument;
}): Promise<ReviewerResult> {
  const {
    task,
    repoRoot,
    reviewConfig,
    model,
    authStorage,
    modelRegistry,
    outputDir,
    baseRef,
    debugWriter,
    document,
  } = params;
  const sessionLabel = sessionLabelForTask(task);
  const schema = buildReviewPayloadSchema([task.perspective]);
  const prompt = buildReviewerPrompt({
    promptTemplates: reviewConfig.prompts,
    reviewerId: task.reviewerId,
    perspective: task.perspective,
    baseRef,
    document,
    outputDir,
  });

  const runResult = await runAgentSession({
    sessionLabel,
    cwd: repoRoot,
    model,
    authStorage,
    modelRegistry,
    prompt,
    tools: [...REVIEW_TOOLS, "emit_review_payload"],
    requireToolUse: true,
    thinkingLevel: "medium",
    debugWriter,
    customTools: [createReviewerStructuredTool(schema)],
    structuredToolName: "emit_review_payload",
  });

  const reviewDir = `${outputDir}/reviews`;
  writeText(`${reviewDir}/${sessionLabel}.raw.txt`, runResult.text);

  const payload = applyReviewRules(
    reviewPayloadFromStructuredPayload(runResult.structuredPayload, [task.perspective]),
  );
  writeJson(`${reviewDir}/${sessionLabel}.review.json`, payload);

  return {
    reviewerId: task.reviewerId,
    perspectiveId: task.perspective.id,
    perspectiveTitle: task.perspective.title,
    runIndex: task.runIndex,
    sessionId: runResult.sessionId,
    rawText: runResult.text,
    payload,
    comments: renderCommentsFromPayload(payload),
  };
}

async function runMergeAgent(params: {
  repoRoot: string;
  reviewConfig: ReviewConfiguration;
  outputDir: string;
  model: any;
  authStorage: AuthStorage;
  modelRegistry: ModelRegistry;
  reviewerResults: ReviewerResult[];
  perspectives: PerspectiveDefinition[];
  debugWriter: ReturnType<typeof createDebugWriter>;
  document?: ReviewDocument;
}): Promise<ReviewPayload> {
  const {
    repoRoot,
    reviewConfig,
    outputDir,
    model,
    authStorage,
    modelRegistry,
    reviewerResults,
    perspectives,
    debugWriter,
    document,
  } = params;

  const schema = buildReviewPayloadSchema(perspectives);
  const prompt = buildMergePrompt({
    promptTemplates: reviewConfig.prompts,
    reviewerResults,
    perspectives,
    document,
    outputDir,
  });
  const runResult = await runAgentSession({
    sessionLabel: "merge",
    cwd: repoRoot,
    model,
    authStorage,
    modelRegistry,
    prompt,
    tools: ["emit_merged_payload"],
    requireToolUse: false,
    thinkingLevel: "medium",
    debugWriter,
    customTools: [createMergeStructuredTool(schema)],
    structuredToolName: "emit_merged_payload",
  });

  writeText(`${outputDir}/merge.raw.txt`, runResult.text);

  try {
    return applyReviewRules(
      reviewPayloadFromStructuredPayload(runResult.structuredPayload, perspectives),
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log(`merge agent output could not be parsed; falling back to reviewer union (${message})`);
    return mergeReviewerPayloadsFallback(reviewerResults, perspectives);
  }
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const targetCwd = getTargetCwd(options.repoPath);
  const repoRoot = ensureGitRepository(targetCwd);
  const reviewConfigFile = resolveReviewConfigFile({
    configFile: options.configFile,
    repoRoot,
  });
  const outputDir = createOutputDir(options.tmpRoot, repoRoot);
  const debugWriter = createDebugWriter();
  const reviewConfig = loadReviewConfiguration(reviewConfigFile);
  const activePerspectives = resolvePerspectives(reviewConfig, options.perspectives);
  const document = loadReviewDocument(options.docPathOrUrl);

  log(`repo root: ${repoRoot}`);
  log(`config file: ${reviewConfigFile}`);
  log(`base ref: ${options.baseRef}`);
  log(`concurrency limit: ${options.parallel}`);
  log(`perspectives: ${activePerspectives.map((perspective) => `${perspective.id}x${perspective.runs}`).join(", ")}`);
  log(`output dir: ${outputDir}`);
  if (document) {
    log(`doc context: ${document.label}`);
  }

  stepLog("init", "initializing auth and model registry");
  const authStorage = AuthStorage.create();
  const modelRegistry = ModelRegistry.create(authStorage);
  const reviewerModel = resolveOpenAIModel(modelRegistry, options.modelId);
  const mergeModel = resolveOpenAIModel(modelRegistry, options.mergeModelId);

  log(`reviewer model: ${reviewerModel.provider}/${reviewerModel.id}`);
  log(`merge model: ${mergeModel.provider}/${mergeModel.id}`);

  let reviewerId = 0;
  const reviewerTasks: ReviewerTask[] = activePerspectives.flatMap((perspective) =>
    Array.from({ length: perspective.runs }, (_, index) => {
      reviewerId += 1;
      return {
        reviewerId,
        perspective,
        runIndex: index + 1,
      };
    }),
  );

  stepLog(
    "reviewers",
    `starting ${reviewerTasks.length} review tasks with concurrency ${Math.min(options.parallel, reviewerTasks.length)}`,
  );

  const reviewerSettled = await runWithConcurrency(reviewerTasks, options.parallel, (task) =>
    runReviewer({
      task,
      repoRoot,
      reviewConfig,
      model: reviewerModel,
      authStorage,
      modelRegistry,
      outputDir,
      baseRef: options.baseRef,
      debugWriter,
      document,
    }),
  );

  const reviewerResults: ReviewerResult[] = [];
  for (const [index, result] of reviewerSettled.entries()) {
    const sessionLabel = sessionLabelForTask(reviewerTasks[index]);
    if (result.status === "fulfilled") {
      reviewerResults.push(result.value);
      continue;
    }

    const message = result.reason instanceof Error ? result.reason.stack ?? result.reason.message : String(result.reason);
    log(`[${sessionLabel}] failed: ${message}`);
    writeText(`${outputDir}/reviews/${sessionLabel}.error.txt`, message);
  }

  if (reviewerResults.length === 0) {
    throw new Error("All reviewer agents failed.");
  }

  const coverage = buildCoverage(activePerspectives, reviewerResults);
  const missingPerspectives = explainCoverageGaps(coverage);
  if (missingPerspectives.length > 0) {
    throw new Error(`No valid reviewer output for perspectives: ${missingPerspectives.join(", ")}`);
  }

  stepLog(
    "reviewers",
    `${reviewerResults.length}/${reviewerTasks.length} review tasks completed successfully`,
  );
  writeJson(
    `${outputDir}/reviews/index.json`,
    reviewerResults.map((result) => ({
      reviewerId: result.reviewerId,
      perspectiveId: result.perspectiveId,
      perspectiveTitle: result.perspectiveTitle,
      runIndex: result.runIndex,
      sessionId: result.sessionId,
      commentCount: result.comments.length,
      recommendation: result.payload.mergeRecommendation,
    })),
  );
  writeJson(`${outputDir}/merge.input-summary.json`, summarizeMergeInput(reviewerResults));

  let mergedPayload: ReviewPayload;
  if (reviewerResults.length === 1) {
    stepLog("merge", "single successful reviewer result; skipping merge agent");
    writeText(`${outputDir}/merge.raw.txt`, "merge skipped: single successful reviewer result\n");
    mergedPayload = reviewerResults[0].payload;
  } else {
    stepLog("merge", "starting merge agent");
    mergedPayload = await runMergeAgent({
      repoRoot,
      reviewConfig,
      outputDir,
      model: mergeModel,
      authStorage,
      modelRegistry,
      reviewerResults,
      perspectives: activePerspectives,
      debugWriter,
      document,
    });
  }

  const mergedComments = renderCommentsFromPayload(mergedPayload);
  writeJson(`${outputDir}/merged-review.json`, mergedPayload);
  writeJson(`${outputDir}/merge.comments.json`, mergedComments);
  const reviewReport = buildReviewReport(mergedPayload, coverage);
  writeJson(`${outputDir}/review-report.json`, reviewReport);
  writeText(`${outputDir}/summary.md`, renderSummaryMarkdown(mergedPayload, coverage));

  stepLog("output", `writing difit artifacts with base ref ${options.baseRef}`);
  const artifacts = createDifitCommandArtifacts(repoRoot, outputDir, mergedComments, options.baseRef);
  writeJson(`${outputDir}/metadata.json`, {
    repoRoot,
    configFile: reviewConfigFile,
    baseRef: options.baseRef,
    reviewerModel: `${reviewerModel.provider}/${reviewerModel.id}`,
    mergeModel: `${mergeModel.provider}/${mergeModel.id}`,
    concurrencyLimit: options.parallel,
    perspectives: coverage,
    reviewerTaskCount: reviewerTasks.length,
    successfulReviewers: reviewerResults.length,
    outputDir,
    docContext: document?.label,
    mergedReviewPath: `${outputDir}/merged-review.json`,
    summaryPath: `${outputDir}/summary.md`,
    reportPath: `${outputDir}/review-report.json`,
    commentsPath: artifacts.commentsPath,
    scriptPath: artifacts.scriptPath,
    command: artifacts.command,
  });

  process.stdout.write(`${artifacts.command}\n`);
}

main().catch((error) => {
  const message = error instanceof Error ? error.stack ?? error.message : String(error);
  process.stderr.write(`${message}\n`);
  process.exit(1);
});
