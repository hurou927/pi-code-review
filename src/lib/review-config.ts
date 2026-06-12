import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";
import type {
  PerspectiveDefinition,
  ReviewPromptTemplates,
  ReviewConfiguration,
  ReviewDocument,
} from "./types.js";

const BUNDLED_REVIEW_ROOT = fileURLToPath(new URL("../../.pi-review/", import.meta.url));
const YAML_REVIEW_FILES = ["review-config.yaml", "review-config.yml"] as const;
const LEGACY_REVIEW_FILES = [
  "perspectives.json",
  "review-prompt.md",
  "merge-prompt.md",
  "common-prompt.md",
] as const;

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function expectObject(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label} must be an object`);
  }
  return value as Record<string, unknown>;
}

function normalizePerspective(input: unknown): PerspectiveDefinition {
  const record = expectObject(input, "Perspective");
  const rawChecks = record.checks;
  if (!Array.isArray(rawChecks) || rawChecks.length === 0) {
    throw new Error("Perspective checks must be a non-empty array");
  }

  const checks = rawChecks.map((check, index) => {
    const checkRecord = expectObject(check, `Perspective check[${index}]`);
    if (!isNonEmptyString(checkRecord.id) || !isNonEmptyString(checkRecord.title)) {
      throw new Error("Each perspective check must have id and title");
    }
    return {
      id: checkRecord.id.trim(),
      title: checkRecord.title.trim(),
    };
  });

  const runs = Number(record.runs);
  if (
    !isNonEmptyString(record.id) ||
    !isNonEmptyString(record.title) ||
    !isNonEmptyString(record.prompt) ||
    !Number.isInteger(runs) ||
    runs < 1
  ) {
    throw new Error("Perspective must have id, title, prompt, and integer runs >= 1");
  }

  const duplicateChecks = checks.find(
    (check, index) => checks.findIndex((candidate) => candidate.id === check.id) !== index,
  );
  if (duplicateChecks) {
    throw new Error(`Duplicate check id found: ${duplicateChecks.id}`);
  }

  return {
    id: record.id.trim(),
    title: record.title.trim(),
    prompt: record.prompt.trim(),
    runs,
    checks,
  };
}

function isDirectory(filePath: string): boolean {
  try {
    return statSync(filePath).isDirectory();
  } catch {
    return false;
  }
}

function isFile(filePath: string): boolean {
  try {
    return statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function findYamlConfigPath(reviewRoot: string): string | undefined {
  for (const name of YAML_REVIEW_FILES) {
    const filePath = path.join(reviewRoot, name);
    if (isFile(filePath)) {
      return filePath;
    }
  }
  return undefined;
}

function hasLegacyReviewFiles(reviewRoot: string): boolean {
  return LEGACY_REVIEW_FILES.every((name) => isFile(path.join(reviewRoot, name)));
}

function hasSupportedReviewConfig(reviewRoot: string): boolean {
  return Boolean(findYamlConfigPath(reviewRoot) || hasLegacyReviewFiles(reviewRoot));
}

export function getBundledReviewRoot(): string {
  return BUNDLED_REVIEW_ROOT;
}

export function resolveReviewRoot(params: {
  configRoot?: string;
  repoRoot: string;
}): string {
  const { configRoot, repoRoot } = params;

  if (configRoot) {
    if (!isDirectory(configRoot)) {
      throw new Error(`Config root is not a directory: ${configRoot}`);
    }
    if (!hasSupportedReviewConfig(configRoot)) {
      throw new Error(
        `Config root must contain review-config.yaml or legacy review files: ${configRoot}`,
      );
    }
    return configRoot;
  }

  const repoLocalRoot = path.join(repoRoot, ".pi-review");
  if (isDirectory(repoLocalRoot) && hasSupportedReviewConfig(repoLocalRoot)) {
    return repoLocalRoot;
  }

  return BUNDLED_REVIEW_ROOT;
}

function normalizePromptTemplates(input: unknown): ReviewPromptTemplates {
  const record = expectObject(input, "Review prompts");
  if (
    !isNonEmptyString(record.review) ||
    !isNonEmptyString(record.merge) ||
    !isNonEmptyString(record.common)
  ) {
    throw new Error("Review prompts must include non-empty review, merge, and common strings");
  }

  return {
    review: record.review.trim(),
    merge: record.merge.trim(),
    common: record.common.trim(),
  };
}

function normalizePerspectives(input: unknown): PerspectiveDefinition[] {
  if (!Array.isArray(input) || input.length === 0) {
    throw new Error("Review configuration must contain a non-empty perspectives array");
  }

  const perspectives = input.map(normalizePerspective);
  const duplicatePerspective = perspectives.find(
    (perspective, index) =>
      perspectives.findIndex((candidate) => candidate.id === perspective.id) !== index,
  );
  if (duplicatePerspective) {
    throw new Error(`Duplicate perspective id found: ${duplicatePerspective.id}`);
  }

  return perspectives;
}

function loadYamlReviewConfiguration(reviewRoot: string, configPath: string): ReviewConfiguration {
  const raw = parseYaml(readFileSync(configPath, "utf8")) as unknown;
  const record = expectObject(raw, `Review configuration (${configPath})`);

  return {
    prompts: normalizePromptTemplates(record.prompts),
    perspectives: normalizePerspectives(record.perspectives),
  };
}

function loadLegacyReviewConfiguration(reviewRoot: string): ReviewConfiguration {
  const raw = JSON.parse(readFileSync(path.join(reviewRoot, "perspectives.json"), "utf8")) as unknown;
  const record = expectObject(raw, "Review configuration");

  return {
    prompts: {
      review: readFileSync(path.join(reviewRoot, "review-prompt.md"), "utf8").trim(),
      merge: readFileSync(path.join(reviewRoot, "merge-prompt.md"), "utf8").trim(),
      common: readFileSync(path.join(reviewRoot, "common-prompt.md"), "utf8").trim(),
    },
    perspectives: normalizePerspectives(record.perspectives),
  };
}

export function loadReviewConfiguration(reviewRoot: string): ReviewConfiguration {
  const yamlConfigPath = findYamlConfigPath(reviewRoot);
  if (yamlConfigPath) {
    return loadYamlReviewConfiguration(reviewRoot, yamlConfigPath);
  }

  if (hasLegacyReviewFiles(reviewRoot)) {
    return loadLegacyReviewConfiguration(reviewRoot);
  }

  throw new Error(`No supported review configuration found in: ${reviewRoot}`);
}

export function resolvePerspectives(
  config: ReviewConfiguration,
  requestedIds: string[],
): PerspectiveDefinition[] {
  if (requestedIds.length === 0) {
    return config.perspectives;
  }

  const byId = new Map(config.perspectives.map((perspective) => [perspective.id, perspective]));
  const resolved = requestedIds.map((id) => {
    const perspective = byId.get(id);
    if (!perspective) {
      throw new Error(
        `Unknown perspective: ${id} (known: ${config.perspectives.map((item) => item.id).join(", ")})`,
      );
    }
    return perspective;
  });

  const duplicateRequested = resolved.find(
    (perspective, index) =>
      resolved.findIndex((candidate) => candidate.id === perspective.id) !== index,
  );
  if (duplicateRequested) {
    throw new Error(`Perspective specified multiple times: ${duplicateRequested.id}`);
  }

  return resolved;
}

export function loadReviewDocument(docPathOrUrl?: string): ReviewDocument | undefined {
  if (!docPathOrUrl) {
    return undefined;
  }

  if (docPathOrUrl.startsWith("https://") || docPathOrUrl.startsWith("http://")) {
    return {
      source: "url",
      label: docPathOrUrl,
      content: docPathOrUrl,
    };
  }

  const resolvedPath = path.resolve(process.cwd(), docPathOrUrl);
  try {
    if (!statSync(resolvedPath).isFile()) {
      throw new Error("not a file");
    }
  } catch {
    throw new Error(`--doc must be a readable file path or URL: ${docPathOrUrl}`);
  }

  const content = readFileSync(resolvedPath, "utf8");
  return {
    source: "file",
    label: resolvedPath,
    content,
  };
}
