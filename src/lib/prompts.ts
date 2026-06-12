import type {
  PerspectiveDefinition,
  ReviewDocument,
  ReviewPayload,
  ReviewerResult,
} from "./types.js";
import { readPromptTemplate } from "./review-config.js";

function renderDocumentContext(document: ReviewDocument | undefined): string | null {
  if (!document) {
    return null;
  }

  if (document.source === "url") {
    return [
      "参考ドキュメント:",
      `- URL: ${document.label}`,
      "- 必要なら bash で内容を確認してください。",
    ].join("\n");
  }

  const trimmed = document.content.trim();
  const excerpt = trimmed.length > 12000 ? `${trimmed.slice(0, 12000)}\n... (truncated)` : trimmed;
  return [
    "参考ドキュメント:",
    `- source: ${document.label}`,
    "```text",
    excerpt,
    "```",
  ].join("\n");
}

function renderChecks(perspective: PerspectiveDefinition): string {
  return perspective.checks.map((check) => `- ${check.id}: ${check.title}`).join("\n");
}

export function buildReviewerPrompt(params: {
  reviewRoot: string;
  reviewerId: number;
  perspective: PerspectiveDefinition;
  baseRef: string;
  document?: ReviewDocument;
  outputDir: string;
}): string {
  const { reviewRoot, reviewerId, perspective, baseRef, document, outputDir } = params;
  const sections = [
    `reviewer id: reviewer-${reviewerId}`,
    `観点: ${perspective.id} (${perspective.title})`,
    `出力ディレクトリ: ${outputDir}`,
    `base ref: ${baseRef}`,
    readPromptTemplate(reviewRoot, "review-prompt.md"),
    readPromptTemplate(reviewRoot, "common-prompt.md"),
    [
      "この観点で必ず埋める check:",
      renderChecks(perspective),
      "",
      `この観点の重点事項: ${perspective.prompt}`,
      `最初に \`git status --short\`、\`git diff --merge-base ${baseRef} HEAD --no-ext-diff --patch --submodule=diff\` を実行してください。`,
      "最後は `emit_review_payload` ツールを呼び出してください。",
      "findings の sourcePerspective には必ずこの観点 ID だけを入れてください。",
      "summaryPoints は 1〜5 件で、この観点で見た論点に絞ってください。",
    ].join("\n"),
    renderDocumentContext(document),
  ];

  return sections.filter((section): section is string => Boolean(section && section.trim())).join("\n\n");
}

export function buildMergePrompt(params: {
  reviewRoot: string;
  reviewerResults: ReviewerResult[];
  perspectives: PerspectiveDefinition[];
  document?: ReviewDocument;
  outputDir: string;
}): string {
  const { reviewRoot, reviewerResults, perspectives, document, outputDir } = params;
  const reviewerOutputs = reviewerResults.map((result) =>
    [
      `## ${result.perspectiveId} run ${result.runIndex}`,
      `sessionId: ${result.sessionId}`,
      "```json",
      JSON.stringify(result.payload, null, 2),
      "```",
    ].join("\n"),
  );

  const activeChecks = perspectives.map((perspective) =>
    [`### ${perspective.id} (${perspective.title})`, renderChecks(perspective)].join("\n"),
  );

  const sections = [
    `merge output dir: ${outputDir}`,
    `対象観点: ${perspectives.map((perspective) => perspective.id).join(", ")}`,
    readPromptTemplate(reviewRoot, "merge-prompt.md"),
    readPromptTemplate(reviewRoot, "common-prompt.md"),
    ["統合対象の check 一覧:", ...activeChecks].join("\n\n"),
    renderDocumentContext(document),
    "# reviewer outputs\n\n" + reviewerOutputs.join("\n\n"),
  ];

  return sections.filter((section): section is string => Boolean(section && section.trim())).join("\n\n");
}

export function summarizeMergeInput(reviewerResults: ReviewerResult[]): Array<{
  perspectiveId: string;
  runIndex: number;
  findings: number;
  recommendation: ReviewPayload["mergeRecommendation"];
}> {
  return reviewerResults.map((result) => ({
    perspectiveId: result.perspectiveId,
    runIndex: result.runIndex,
    findings:
      Object.values(result.payload.checks).reduce((count, check) => count + check.findings.length, 0) +
      result.payload.additionalFindings.length,
    recommendation: result.payload.mergeRecommendation,
  }));
}
