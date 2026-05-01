#!/usr/bin/env node

import { AuthStorage, ModelRegistry } from "@mariozechner/pi-coding-agent";
import { runAgentSession } from "./lib/agent-runner.js";
import { parseArgs } from "./lib/cli.js";
import { commentsFromStructuredPayload, dedupeComments, selectMergedThreadComments } from "./lib/comments.js";
import { createDifitCommandArtifacts, writeJson, writeText } from "./lib/files.js";
import { createDebugWriter, log, stepLog } from "./lib/logging.js";
import { buildMergePrompt, buildReviewerPrompt, getReviewerLens } from "./lib/prompts.js";
import { createOutputDir, ensureGitRepository, getTargetCwd, resolveOpenAIModel } from "./lib/repo.js";
import { createMergeStructuredTool, createReviewerStructuredTool } from "./lib/structured-tools.js";
import { MAX_MERGED_COMMENTS, REVIEW_TOOLS, type ReviewerResult } from "./lib/types.js";

async function runReviewer(params: {
  reviewerId: number;
  totalReviewers: number;
  repoRoot: string;
  model: any;
  authStorage: AuthStorage;
  modelRegistry: ModelRegistry;
  outputDir: string;
  baseRef: string;
  debugWriter: ReturnType<typeof createDebugWriter>;
}): Promise<ReviewerResult> {
  const { reviewerId, totalReviewers, repoRoot, model, authStorage, modelRegistry, outputDir, baseRef, debugWriter } = params;
  const lens = getReviewerLens(reviewerId - 1);
  const sessionLabel = `review-${String(reviewerId).padStart(2, "0")}`;
  const prompt = buildReviewerPrompt(reviewerId, totalReviewers, lens, baseRef);

  const runResult = await runAgentSession({
    sessionLabel,
    cwd: repoRoot,
    model,
    authStorage,
    modelRegistry,
    prompt,
    tools: [...REVIEW_TOOLS, "emit_review_comments"],
    requireToolUse: true,
    thinkingLevel: "medium",
    debugWriter,
    customTools: [createReviewerStructuredTool()],
    structuredToolName: "emit_review_comments",
  });

  const reviewDir = `${outputDir}/reviews`;
  const rawPath = `${reviewDir}/${sessionLabel}.raw.txt`;
  const parsedPath = `${reviewDir}/${sessionLabel}.comments.json`;
  writeText(rawPath, runResult.text);

  const comments = commentsFromStructuredPayload(runResult.structuredPayload);
  writeJson(parsedPath, comments);

  return {
    reviewerId,
    lens,
    sessionId: runResult.sessionId,
    rawText: runResult.text,
    comments,
  };
}

async function runMergeAgent(params: {
  repoRoot: string;
  outputDir: string;
  model: any;
  authStorage: AuthStorage;
  modelRegistry: ModelRegistry;
  reviewerResults: ReviewerResult[];
  debugWriter: ReturnType<typeof createDebugWriter>;
}) {
  const { repoRoot, outputDir, model, authStorage, modelRegistry, reviewerResults, debugWriter } = params;
  const prompt = buildMergePrompt(reviewerResults);
  const runResult = await runAgentSession({
    sessionLabel: "merge",
    cwd: repoRoot,
    model,
    authStorage,
    modelRegistry,
    prompt,
    tools: ["emit_merged_comments"],
    requireToolUse: false,
    thinkingLevel: "medium",
    debugWriter,
    customTools: [createMergeStructuredTool()],
    structuredToolName: "emit_merged_comments",
  });

  const rawPath = `${outputDir}/merge.raw.txt`;
  writeText(rawPath, runResult.text);

  try {
    const mergedComments = selectMergedThreadComments(
      commentsFromStructuredPayload(runResult.structuredPayload),
    );
    writeJson(`${outputDir}/merge.comments.json`, mergedComments);
    return dedupeComments(mergedComments);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log(`merge agent output could not be parsed; falling back to deduped reviewer comments (${message})`);
    const fallback = dedupeComments(
      reviewerResults.flatMap((reviewerResult) =>
        reviewerResult.comments.filter(
          (comment) => comment.type === "thread" && comment.position.side === "new",
        ),
      ),
    ).slice(0, MAX_MERGED_COMMENTS);
    writeJson(`${outputDir}/merge.comments.json`, fallback);
    return fallback;
  }
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const targetCwd = getTargetCwd(options.repoPath);
  const repoRoot = ensureGitRepository(targetCwd);
  const outputDir = createOutputDir(options.tmpRoot, repoRoot);
  const debugWriter = createDebugWriter();

  log(`repo root: ${repoRoot}`);
  log(`base ref: ${options.baseRef}`);
  log(`parallel reviewers: ${options.parallel}`);
  log(`output dir: ${outputDir}`);

  stepLog("init", "initializing auth and model registry");
  const authStorage = AuthStorage.create();
  const modelRegistry = ModelRegistry.create(authStorage);
  const reviewerModel = resolveOpenAIModel(modelRegistry, options.modelId);
  const mergeModel = resolveOpenAIModel(modelRegistry, options.mergeModelId);

  log(`reviewer model: ${reviewerModel.provider}/${reviewerModel.id}`);
  log(`merge model: ${mergeModel.provider}/${mergeModel.id}`);

  stepLog("reviewers", `starting ${options.parallel} parallel reviewer agents`);
  const reviewerPromises = Array.from({ length: options.parallel }, (_, index) =>
    runReviewer({
      reviewerId: index + 1,
      totalReviewers: options.parallel,
      repoRoot,
      model: reviewerModel,
      authStorage,
      modelRegistry,
      outputDir,
      baseRef: options.baseRef,
      debugWriter,
    }),
  );

  const reviewerSettled = await Promise.allSettled(reviewerPromises);
  const reviewerResults: ReviewerResult[] = [];
  for (const [index, result] of reviewerSettled.entries()) {
    const sessionLabel = `review-${String(index + 1).padStart(2, "0")}`;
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

  stepLog("reviewers", `${reviewerResults.length}/${options.parallel} reviewer agents completed successfully`);
  writeJson(
    `${outputDir}/reviews/index.json`,
    reviewerResults.map((result) => ({
      reviewerId: result.reviewerId,
      lens: result.lens,
      sessionId: result.sessionId,
      commentCount: result.comments.length,
    })),
  );

  stepLog("merge", "starting merge agent");
  const mergedComments = await runMergeAgent({
    repoRoot,
    outputDir,
    model: mergeModel,
    authStorage,
    modelRegistry,
    reviewerResults,
    debugWriter,
  });

  stepLog("output", `writing difit artifacts with base ref ${options.baseRef}`);
  const artifacts = createDifitCommandArtifacts(repoRoot, outputDir, mergedComments, options.baseRef);
  writeJson(`${outputDir}/metadata.json`, {
    repoRoot,
    baseRef: options.baseRef,
    reviewerModel: `${reviewerModel.provider}/${reviewerModel.id}`,
    mergeModel: `${mergeModel.provider}/${mergeModel.id}`,
    reviewerCount: options.parallel,
    successfulReviewers: reviewerResults.length,
    outputDir,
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
