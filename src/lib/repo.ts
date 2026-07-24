import { execFileSync } from "node:child_process";
import { mkdirSync, statSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { randomUUID } from "node:crypto";
import type { Model } from "@earendil-works/pi-ai";
import { ModelRuntime } from "@earendil-works/pi-coding-agent";

export function shellQuote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

function sanitizePathPart(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]/g, "-");
}

function formatTimestamp(date: Date): string {
  const pad = (value: number, width = 2) => String(value).padStart(width, "0");
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
    pad(date.getMilliseconds(), 3),
  ].join("");
}

export function getTargetCwd(inputPath?: string): string {
  if (!inputPath) {
    return process.cwd();
  }

  const targetPath = path.resolve(inputPath);
  try {
    if (!statSync(targetPath).isDirectory()) {
      throw new Error("Target path is not a directory");
    }
  } catch {
    throw new Error(`Target path is not a directory: ${targetPath}`);
  }
  return targetPath;
}

export function runGit(cwd: string, args: string[]): string {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

export function ensureGitRepository(cwd: string): string {
  try {
    return runGit(cwd, ["rev-parse", "--show-toplevel"]);
  } catch {
    throw new Error(`Target directory is not a git repository: ${cwd}`);
  }
}

export function resolveOpenAIModel(modelRuntime: ModelRuntime, modelId: string): Model<any> {
  const model = modelRuntime.getModel("openai", modelId);
  if (!model) {
    throw new Error(`OpenAI model definition not found: ${modelId}`);
  }
  if (!modelRuntime.hasConfiguredAuth("openai")) {
    throw new Error(`No configured auth for openai/${modelId}. Set OPENAI_API_KEY first.`);
  }
  return model;
}

export function createOutputDir(tmpRoot: string, repoRoot: string): string {
  const repoName = sanitizePathPart(path.basename(repoRoot) || "repo");
  const runDir = path.join(
    path.resolve(tmpRoot),
    `${formatTimestamp(new Date())}-${randomUUID().slice(0, 8)}`,
  );
  mkdirSync(path.resolve(tmpRoot), { recursive: true });
  mkdirSync(runDir);
  const outputDir = path.join(runDir, repoName);
  mkdirSync(outputDir);
  mkdirSync(path.join(outputDir, "reviews"));
  return outputDir;
}
