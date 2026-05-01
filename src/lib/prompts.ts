import type { ReviewerResult } from "./types.js";
import { REVIEWER_LENSES } from "./types.js";

export function getReviewerLens(index: number): string {
  return REVIEWER_LENSES[index % REVIEWER_LENSES.length];
}

export function buildReviewerPrompt(
  reviewerId: number,
  totalReviewers: number,
  lens: string,
  baseRef: string,
): string {
  return [
    `あなたは独立したコードレビュアー reviewer-${reviewerId}/${totalReviewers} です。`,
    `今回の重点観点: ${lens}`,
    `比較対象の base ref は ${baseRef} です。branch diff は three-dot diff で扱ってください。`,
    "bash / read / grep / find / ls を必ず使って確認してください。",
    `最初に \`git status --short\`、\`git diff --merge-base ${baseRef} HEAD --no-ext-diff --patch --submodule=diff\` を実行してください。`,
    "必要に応じて関連する実装、呼び出し元、参照先、設定、テストを読んでください。",
    "レビュー対象はバグ、仕様逸脱、回帰、セキュリティ問題、欠けているテストです。",
    "diff に存在する行へ紐づけられる指摘だけを返してください。位置が特定できない指摘は捨ててください。",
    "最終回答はテキストではなく `emit_review_comments` ツールを最後に呼び出してください。",
    "ルール:",
    "- filePath はリポジトリルートからの相対パス",
    "- position.side は必ず `new`",
    "- position.line は diff の新しい行番号",
    "- body は日本語。2〜4行程度で簡潔に",
    "- 同じ指摘は重複させない",
    "- 件数は最大 12 件",
    "- 問題がなければ comments を空配列にする",
  ].join("\n");
}

export function buildMergePrompt(reviewerResults: ReviewerResult[]): string {
  const mergeInput = reviewerResults.map((result) => ({
    reviewerId: result.reviewerId,
    lens: result.lens,
    comments: result.comments,
  }));

  return [
    "あなたはコードレビュー結果を統合する merge agent です。",
    "以下の reviewer ごとのコメント候補をマージし、difit に投入する最終コメント配列を作ってください。",
    "最終回答はテキストではなく `emit_merged_comments` ツールを最後に呼び出してください。",
    "ルール:",
    "- 意味的に同じ指摘は 1 つに統合する",
    "- filePath / line / side は reviewer 入力に存在する値だけを使い、勝手に新しい位置を作らない",
    "- position.side は `new` だけを使う",
    "- 同じ filePath と line に複数の論点があるときは 1 コメントへ統合してよい",
    "- body は日本語で簡潔に。重要度の高いものを優先する",
    "- type は `thread` だけを使う",
    "- 最終件数は最大 20 件",
    "- コメントがなければ comments を空配列にする",
    "",
    JSON.stringify(mergeInput, null, 2),
  ].join("\n");
}
