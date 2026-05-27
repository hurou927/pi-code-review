import path from "node:path";
import type {
  DiffComment,
  PerspectiveCoverage,
  PerspectiveDefinition,
  ReviewCheckResult,
  ReviewFinding,
  ReviewPayload,
  ReviewReport,
  ReviewerResult,
} from "./types.js";
import { MAX_MERGED_COMMENTS, MAX_SUMMARY_POINTS } from "./types.js";

function normalizeRelativeFilePath(filePath: string): string {
  const normalized = path.posix.normalize(filePath.replaceAll("\\", "/"));
  const segments = normalized.split("/");
  if (
    normalized === "." ||
    normalized.startsWith("../") ||
    normalized.startsWith("/") ||
    segments.includes("..")
  ) {
    throw new Error("filePath must stay within the repository root");
  }
  return normalized;
}

function expectObject(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label} must be an object`);
  }
  return value as Record<string, unknown>;
}

function dedupeStrings(values: string[], limit = Number.MAX_SAFE_INTEGER): string[] {
  const seen = new Set<string>();
  const deduped: string[] = [];
  for (const value of values) {
    const normalized = value.trim();
    if (!normalized || seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    deduped.push(normalized);
    if (deduped.length >= limit) {
      break;
    }
  }
  return deduped;
}

function findingKey(finding: ReviewFinding): string {
  return [
    finding.id,
    finding.codeLocation.filePath,
    finding.codeLocation.line,
    finding.priority,
    finding.title,
    finding.body,
    finding.source,
  ].join("::");
}

function normalizeFinding(input: unknown, allowedPerspectiveIds: Set<string>): ReviewFinding {
  const record = expectObject(input, "Finding");
  const sourcePerspective = Array.isArray(record.sourcePerspective)
    ? dedupeStrings(
        record.sourcePerspective.map((value) => {
          if (typeof value !== "string") {
            throw new Error("sourcePerspective entries must be strings");
          }
          if (!allowedPerspectiveIds.has(value)) {
            throw new Error(`Unknown perspective id in sourcePerspective: ${value}`);
          }
          return value;
        }),
      )
    : null;
  const codeLocation = expectObject(record.codeLocation, "codeLocation");
  const priority = Number(record.priority);
  const side = codeLocation.side;
  const line = Number(codeLocation.line);
  const filePath = record.codeLocation && typeof codeLocation.filePath === "string"
    ? normalizeRelativeFilePath(codeLocation.filePath)
    : null;

  if (
    typeof record.id !== "string" ||
    typeof record.title !== "string" ||
    typeof record.body !== "string" ||
    (record.source !== "spec" && record.source !== "code") ||
    !sourcePerspective ||
    sourcePerspective.length === 0 ||
    !filePath ||
    side !== "new" ||
    !Number.isInteger(line) ||
    line < 1 ||
    ![0, 1, 2, 3].includes(priority)
  ) {
    throw new Error("Invalid finding payload");
  }

  return {
    id: record.id.trim(),
    title: record.title.trim(),
    body: record.body.trim(),
    priority: priority as ReviewFinding["priority"],
    source: record.source,
    sourcePerspective,
    codeLocation: {
      filePath,
      line,
      side: "new",
    },
  };
}

function normalizeCheckResult(
  input: unknown,
  allowedPerspectiveIds: Set<string>,
): ReviewCheckResult {
  const record = expectObject(input, "Check");
  if (
    (record.status !== "ok" && record.status !== "finding" && record.status !== "na") ||
    typeof record.note !== "string" ||
    !Array.isArray(record.findings)
  ) {
    throw new Error("Invalid check payload");
  }

  const findings = record.findings.map((finding) => normalizeFinding(finding, allowedPerspectiveIds));
  if (record.status === "finding" && findings.length === 0) {
    throw new Error("finding status requires at least one finding");
  }
  if ((record.status === "ok" || record.status === "na") && findings.length > 0) {
    throw new Error("ok/na status must not include findings");
  }

  return {
    status: record.status,
    note: record.note.trim(),
    findings,
  };
}

function getCheckDefinitions(perspectives: PerspectiveDefinition[]): Map<string, string> {
  return new Map(
    perspectives.flatMap((perspective) => perspective.checks.map((check) => [check.id, check.title])),
  );
}

export function reviewPayloadFromStructuredPayload(
  payload: unknown,
  perspectives: PerspectiveDefinition[],
): ReviewPayload {
  const record = expectObject(payload, "Structured payload");
  if (!Array.isArray(record.perspectiveIds)) {
    throw new Error("perspectiveIds must be an array");
  }

  const allowedPerspectiveIds = new Set(perspectives.map((perspective) => perspective.id));
  const perspectiveIds = dedupeStrings(
    record.perspectiveIds.map((value) => {
      if (typeof value !== "string") {
        throw new Error("perspectiveIds must be strings");
      }
      if (!allowedPerspectiveIds.has(value)) {
        throw new Error(`Unknown perspective id: ${value}`);
      }
      return value;
    }),
  );
  if (perspectiveIds.length === 0) {
    throw new Error("At least one perspective id is required");
  }

  const checksRecord = expectObject(record.checks, "checks");
  const normalizedChecks: Record<string, ReviewCheckResult> = {};
  for (const perspective of perspectives) {
    for (const check of perspective.checks) {
      if (!(check.id in checksRecord)) {
        throw new Error(`Missing check result: ${check.id}`);
      }
      normalizedChecks[check.id] = normalizeCheckResult(checksRecord[check.id], allowedPerspectiveIds);
    }
  }

  if (!Array.isArray(record.additionalFindings)) {
    throw new Error("additionalFindings must be an array");
  }

  if (
    (record.mergeRecommendation !== "approve" &&
      record.mergeRecommendation !== "comment" &&
      record.mergeRecommendation !== "request_changes") ||
    typeof record.verdictReason !== "string" ||
    !Array.isArray(record.summaryPoints)
  ) {
    throw new Error("Invalid review payload metadata");
  }

  return {
    perspectiveIds,
    checks: normalizedChecks,
    additionalFindings: dedupeFindings(
      record.additionalFindings.map((finding) => normalizeFinding(finding, allowedPerspectiveIds)),
    ),
    mergeRecommendation: record.mergeRecommendation,
    verdictReason: record.verdictReason.trim(),
    summaryPoints: dedupeStrings(
      record.summaryPoints.map((value) => {
        if (typeof value !== "string") {
          throw new Error("summaryPoints entries must be strings");
        }
        return value;
      }),
      MAX_SUMMARY_POINTS,
    ),
  };
}

export function collectFindings(payload: ReviewPayload): ReviewFinding[] {
  return [
    ...Object.values(payload.checks).flatMap((check) => check.findings),
    ...payload.additionalFindings,
  ];
}

export function dedupeFindings(findings: ReviewFinding[]): ReviewFinding[] {
  const seen = new Set<string>();
  const deduped: ReviewFinding[] = [];
  for (const finding of findings) {
    const key = findingKey(finding);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    deduped.push({
      ...finding,
      sourcePerspective: [...finding.sourcePerspective].sort(),
    });
  }

  return deduped.sort((left, right) => {
    const pathCompare = left.codeLocation.filePath.localeCompare(right.codeLocation.filePath);
    if (pathCompare !== 0) {
      return pathCompare;
    }
    const lineCompare = left.codeLocation.line - right.codeLocation.line;
    if (lineCompare !== 0) {
      return lineCompare;
    }
    return left.title.localeCompare(right.title);
  });
}

function mergeCheckResults(checks: ReviewCheckResult[]): ReviewCheckResult {
  const status =
    checks.some((check) => check.status === "finding") ? "finding" :
      checks.some((check) => check.status === "ok") ? "ok" : "na";
  const note =
    status === "finding"
      ? dedupeStrings(checks.map((check) => check.note), 3).join(" / ") || "Merged findings."
      : dedupeStrings(checks.map((check) => check.note), 1)[0] ?? "No issues found.";
  const findings = dedupeFindings(checks.flatMap((check) => check.findings));
  return {
    status,
    note,
    findings,
  };
}

export function mergeReviewerPayloadsFallback(
  reviewerResults: ReviewerResult[],
  perspectives: PerspectiveDefinition[],
): ReviewPayload {
  const checks: Record<string, ReviewCheckResult> = {};
  for (const perspective of perspectives) {
    for (const check of perspective.checks) {
      const matchingChecks = reviewerResults
        .map((result) => result.payload.checks[check.id])
        .filter((value): value is ReviewCheckResult => Boolean(value));
      checks[check.id] =
        matchingChecks.length > 0
          ? mergeCheckResults(matchingChecks)
          : { status: "na", note: "No successful reviewer output for this check.", findings: [] };
    }
  }

  const summaryPoints = dedupeStrings(
    reviewerResults.flatMap((result) => result.payload.summaryPoints),
    MAX_SUMMARY_POINTS,
  );
  const payload = applyReviewRules({
    perspectiveIds: perspectives.map((perspective) => perspective.id),
    checks,
    additionalFindings: dedupeFindings(
      reviewerResults.flatMap((result) => result.payload.additionalFindings),
    ),
    mergeRecommendation: "comment",
    verdictReason: "Merged from successful reviewer outputs.",
    summaryPoints,
  });

  if (!payload.verdictReason) {
    payload.verdictReason = "Merged from successful reviewer outputs.";
  }
  return payload;
}

export function applyReviewRules(payload: ReviewPayload): ReviewPayload {
  const findings = collectFindings(payload);
  const next: ReviewPayload = {
    ...payload,
    checks: Object.fromEntries(
      Object.entries(payload.checks).map(([checkId, check]) => [checkId, { ...check, findings: dedupeFindings(check.findings) }]),
    ),
    additionalFindings: dedupeFindings(payload.additionalFindings),
    summaryPoints: dedupeStrings(payload.summaryPoints, MAX_SUMMARY_POINTS),
  };

  if (findings.length === 0) {
    next.mergeRecommendation = "approve";
    next.verdictReason =
      next.verdictReason || "指摘は見つからず、この範囲ではマージを止める根拠はありません。";
    return next;
  }

  const minPriority = Math.min(...findings.map((finding) => finding.priority));
  if (minPriority >= 3) {
    next.mergeRecommendation = "comment";
    next.verdictReason =
      next.verdictReason || "P3 の軽微な指摘のみのため、人間確認のうえマージ可能です。";
    return next;
  }

  next.mergeRecommendation = "request_changes";
  next.verdictReason =
    next.verdictReason || "修正が必要な指摘を含むため、対応後に再レビューしてください。";
  return next;
}

export function findingToCommentBody(finding: ReviewFinding): string {
  const perspectiveLabel = finding.sourcePerspective.join("/");
  const sourceLabel = finding.source === "spec" ? " / spec" : "";
  return `**[P${finding.priority} / ${perspectiveLabel}${sourceLabel}]** ${finding.title}\n\n${finding.body}`;
}

export function renderCommentsFromPayload(payload: ReviewPayload): DiffComment[] {
  const comments = collectFindings(payload).map((finding) => ({
    type: "thread" as const,
    filePath: finding.codeLocation.filePath,
    position: {
      side: "new" as const,
      line: finding.codeLocation.line,
    },
    body: findingToCommentBody(finding),
  }));

  return dedupeComments(comments).slice(0, MAX_MERGED_COMMENTS);
}

export function dedupeComments(comments: DiffComment[]): DiffComment[] {
  const seen = new Set<string>();
  const deduped: DiffComment[] = [];

  for (const comment of comments) {
    const key = [
      comment.type,
      comment.filePath,
      comment.position.side,
      comment.position.line,
      comment.body,
    ].join("::");
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    deduped.push(comment);
  }

  return deduped.sort((left, right) => {
    const fileCompare = left.filePath.localeCompare(right.filePath);
    if (fileCompare !== 0) {
      return fileCompare;
    }
    const lineCompare = left.position.line - right.position.line;
    if (lineCompare !== 0) {
      return lineCompare;
    }
    return left.body.localeCompare(right.body);
  });
}

export function buildCoverage(
  perspectives: PerspectiveDefinition[],
  reviewerResults: ReviewerResult[],
): PerspectiveCoverage[] {
  return perspectives.map((perspective) => ({
    perspectiveId: perspective.id,
    perspectiveTitle: perspective.title,
    requestedRuns: perspective.runs,
    successfulRuns: reviewerResults.filter((result) => result.perspectiveId === perspective.id).length,
  }));
}

export function renderSummaryMarkdown(
  payload: ReviewPayload,
  coverage: PerspectiveCoverage[],
): string {
  const verdictLabels: Record<ReviewPayload["mergeRecommendation"], string> = {
    approve: "Approve",
    comment: "Comment",
    request_changes: "Request Changes",
  };
  const lines = [
    "## Pi Review",
    "",
    `**Verdict:** ${verdictLabels[payload.mergeRecommendation]}`,
    `**Reason:** ${payload.verdictReason}`,
  ];

  if (payload.summaryPoints.length > 0) {
    lines.push("", ...payload.summaryPoints.map((point) => `- ${point}`));
  }

  if (coverage.length > 0) {
    lines.push(
      "",
      "Coverage: " +
        coverage
          .map(
            (item) =>
              `${item.perspectiveId} ${item.successfulRuns}/${item.requestedRuns}`,
          )
          .join(", "),
    );
  }

  const findings = dedupeFindings(collectFindings(payload));
  if (findings.length > 0) {
    lines.push("", "## Findings");
    for (const finding of findings) {
      lines.push(
        "",
        `### \`${finding.codeLocation.filePath}:${finding.codeLocation.line}\``,
        "",
        findingToCommentBody(finding),
      );
    }
  }

  return `${lines.join("\n")}\n`;
}

export function buildReviewReport(
  payload: ReviewPayload,
  coverage: PerspectiveCoverage[],
): ReviewReport {
  const findings = dedupeFindings(collectFindings(payload));
  return {
    summaryMd: renderSummaryMarkdown(payload, coverage),
    findings: findings.map((finding) => ({
      path: finding.codeLocation.filePath,
      line: finding.codeLocation.line,
      bodyMd: findingToCommentBody(finding),
    })),
    coverage,
  };
}

export function explainCoverageGaps(coverage: PerspectiveCoverage[]): string[] {
  return coverage
    .filter((item) => item.successfulRuns === 0)
    .map((item) => `${item.perspectiveId} (${item.perspectiveTitle})`);
}

export function listCheckTitles(perspectives: PerspectiveDefinition[]): Record<string, string> {
  return Object.fromEntries(getCheckDefinitions(perspectives));
}
