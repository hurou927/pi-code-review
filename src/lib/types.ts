import { Type, type Static } from "typebox";

export type ToolName = "read" | "bash" | "grep" | "find" | "ls";
export type DiffCommentType = "thread" | "reply";
export type DiffSide = "new" | "old";

export interface DiffComment {
  type: DiffCommentType;
  filePath: string;
  position: {
    side: DiffSide;
    line: number;
  };
  body: string;
}

export interface CliOptions {
  repoPath?: string;
  parallel: number;
  baseRef: string;
  modelId: string;
  mergeModelId: string;
  tmpRoot: string;
}

export interface AgentRunResult {
  sessionId: string;
  text: string;
  sawToolExecution: boolean;
  structuredPayload?: StructuredPayload;
}

export interface ReviewerResult {
  reviewerId: number;
  lens: string;
  sessionId: string;
  rawText: string;
  comments: DiffComment[];
}

export type DebugWriter = ((entry: Record<string, unknown>) => void) | null;

export const REVIEW_TOOLS: ToolName[] = ["read", "bash", "grep", "find", "ls"];

export const REVIEW_COMMENT_SCHEMA = Type.Object({
  type: Type.Union([Type.Literal("thread"), Type.Literal("reply")]),
  filePath: Type.String({ minLength: 1 }),
  position: Type.Object({
    side: Type.Union([Type.Literal("new"), Type.Literal("old")]),
    line: Type.Integer({ minimum: 1 }),
  }),
  body: Type.String({ minLength: 1 }),
});

export const REVIEWER_STRUCTURED_OUTPUT_SCHEMA = Type.Object({
  comments: Type.Array(REVIEW_COMMENT_SCHEMA, { maxItems: 12 }),
});

export const MERGE_STRUCTURED_OUTPUT_SCHEMA = Type.Object({
  comments: Type.Array(REVIEW_COMMENT_SCHEMA, { maxItems: 20 }),
});

export type ReviewerStructuredOutput = Static<typeof REVIEWER_STRUCTURED_OUTPUT_SCHEMA>;
export type MergeStructuredOutput = Static<typeof MERGE_STRUCTURED_OUTPUT_SCHEMA>;
export type StructuredPayload = ReviewerStructuredOutput | MergeStructuredOutput;
export const MAX_REVIEWER_COMMENTS = 12;
export const MAX_MERGED_COMMENTS = 20;

export const REVIEWER_LENSES = [
  "正確性と回帰リスク",
  "エッジケースと障害時の挙動",
  "テスト不足と仕様の穴",
  "状態管理とデータ整合性",
  "セキュリティと権限境界",
  "性能とスケーラビリティ",
];
