export type ToolName = "read" | "bash" | "grep" | "find" | "ls";
export type DiffCommentType = "thread" | "reply";
export type DiffSide = "new" | "old";
export type CheckStatus = "ok" | "finding" | "na";
export type FindingSource = "spec" | "code";
export type MergeRecommendation = "approve" | "comment" | "request_changes";
export type FindingPriority = 0 | 1 | 2 | 3;

export interface DiffComment {
  type: DiffCommentType;
  filePath: string;
  position: {
    side: DiffSide;
    line: number;
  };
  body: string;
}

export interface ReviewFinding {
  id: string;
  title: string;
  body: string;
  priority: FindingPriority;
  source: FindingSource;
  sourcePerspective: string[];
  codeLocation: {
    filePath: string;
    line: number;
    side: DiffSide;
  };
}

export interface ReviewCheckResult {
  status: CheckStatus;
  note: string;
  findings: ReviewFinding[];
}

export interface ReviewPayload {
  perspectiveIds: string[];
  checks: Record<string, ReviewCheckResult>;
  additionalFindings: ReviewFinding[];
  mergeRecommendation: MergeRecommendation;
  verdictReason: string;
  summaryPoints: string[];
}

export interface CheckDefinition {
  id: string;
  title: string;
}

export interface PerspectiveDefinition {
  id: string;
  title: string;
  prompt: string;
  runs: number;
  checks: CheckDefinition[];
}

export interface ReviewPromptTemplates {
  review: string;
  merge: string;
  common: string;
}

export interface ReviewConfiguration {
  prompts: ReviewPromptTemplates;
  perspectives: PerspectiveDefinition[];
}

export interface ReviewDocument {
  source: "file" | "url";
  label: string;
  content: string;
}

export interface CliOptions {
  repoPath?: string;
  configRoot?: string;
  parallel: number;
  baseRef: string;
  modelId: string;
  mergeModelId: string;
  tmpRoot: string;
  perspectives: string[];
  docPathOrUrl?: string;
}

export interface AgentRunResult {
  sessionId: string;
  text: string;
  sawToolExecution: boolean;
  structuredPayload?: ReviewPayload;
}

export interface ReviewerResult {
  reviewerId: number;
  perspectiveId: string;
  perspectiveTitle: string;
  runIndex: number;
  sessionId: string;
  rawText: string;
  payload: ReviewPayload;
  comments: DiffComment[];
}

export interface PerspectiveCoverage {
  perspectiveId: string;
  perspectiveTitle: string;
  requestedRuns: number;
  successfulRuns: number;
}

export interface ReviewReport {
  summaryMd: string;
  findings: Array<{
    path: string;
    line: number;
    bodyMd: string;
  }>;
  coverage: PerspectiveCoverage[];
}

export type DebugWriter = ((entry: Record<string, unknown>) => void) | null;

export const REVIEW_TOOLS: ToolName[] = ["read", "bash", "grep", "find", "ls"];
export const MAX_SUMMARY_POINTS = 6;
export const MAX_FINDINGS_PER_CHECK = 8;
export const MAX_REVIEWER_FINDINGS = 12;
export const MAX_MERGED_COMMENTS = 20;
