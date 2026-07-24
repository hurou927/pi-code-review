import type {
  PerspectiveDefinition,
  ReviewPromptTemplates,
  ReviewDocument,
  ReviewPayload,
  ReviewerResult,
} from "./types.js";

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
  promptTemplates: ReviewPromptTemplates;
  reviewerId: number;
  perspective: PerspectiveDefinition;
  baseRef: string;
  document?: ReviewDocument;
  outputDir: string;
}): string {
  const { promptTemplates, reviewerId, perspective, baseRef, document, outputDir } = params;
  const sections = [
    `reviewer id: reviewer-${reviewerId}`,
    `観点: ${perspective.id} (${perspective.title})`,
    `出力ディレクトリ: ${outputDir}`,
    `base ref: ${baseRef}`,
    promptTemplates.review,
    promptTemplates.common,
    [
      "出力要件:",
      `- perspectiveIds には \`${perspective.id}\` だけを入れること。`,
      "この観点で必ず埋める check:",
      renderChecks(perspective),
      "- listed されていない check ID を作らないこと。",
      "- `status: ok` / `status: na` の check では `findings` を空配列にすること。",
      "- `status: finding` の check では `findings` を 1 件以上入れること。",
      "- `additionalFindings` は既存 check にうまく収まらないが diff の新規行に anchor できる指摘だけを入れること。",
      "- `verdictReason` は `mergeRecommendation` の根拠を 1 文で書くこと。",
      "- 最後はテキスト回答ではなく `emit_review_payload` ツールだけを呼び出すこと。",
      "",
      "レビュー実行手順:",
      `この観点の重点事項: ${perspective.prompt}`,
      `1. \`AGENTS.md\` があれば先に読む。`,
      "2. `.codex/review-policy.md` があれば読む。無ければ `.xocde/review-policy.md` も確認する。",
      `3. \`git status --short\` と \`git diff --merge-base ${baseRef} HEAD --no-ext-diff --patch --submodule=diff\` を実行する。`,
      "4. diff に出てくる実装、呼び出し元、設定、テスト、関連ドキュメントだけを追加で読む。",
      "5. findings の `sourcePerspective` には必ずこの観点 ID だけを入れる。",
      "6. `summaryPoints` は 1〜5 件で、この観点で実際に確認した論点だけに絞る。",
    ].join("\n"),
    renderDocumentContext(document),
  ];

  return sections.filter((section): section is string => Boolean(section && section.trim())).join("\n\n");
}

export function buildMergePrompt(params: {
  promptTemplates: ReviewPromptTemplates;
  reviewerResults: ReviewerResult[];
  perspectives: PerspectiveDefinition[];
  document?: ReviewDocument;
  outputDir: string;
}): string {
  const { promptTemplates, reviewerResults, perspectives, document, outputDir } = params;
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
    promptTemplates.merge,
    promptTemplates.common,
    [
      "統合対象の check 一覧:",
      ...activeChecks,
      "",
      "統合時の出力要件:",
      "- `checks` には入力に存在する check ID だけを使うこと。",
      "- reviewer 出力に存在しない finding を捏造しないこと。",
      "- 意味的に同じ指摘を統合した場合、`sourcePerspective` は元の観点 ID を union すること。",
      "- `summaryPoints` は重複を避けつつ統合し、必要なら表現を短く再構成してよい。",
      "- 最後はテキスト回答ではなく `emit_merged_payload` ツールだけを呼び出すこと。",
      "",
      "統合手順:",
      "1. `AGENTS.md` があれば先に読む。",
      "2. `.codex/review-policy.md` があれば読む。無ければ `.xocde/review-policy.md` も確認する。",
      "3. diff と reviewer outputs を根拠として読み、意味的重複だけをまとめる。",
      "4. 根拠が弱い場合でも reviewer 出力にある独立指摘は安易に落とさない。",
    ].join("\n\n"),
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
