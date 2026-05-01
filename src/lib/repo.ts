import { execFileSync } from "node:child_process";
import { mkdirSync, statSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import type { Model } from "@mariozechner/pi-ai";
import { ModelRegistry } from "@mariozechner/pi-coding-agent";

export function shellQuote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

function sanitizePathPart(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]/g, "-");
}

function formatTimestamp(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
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

export function resolveOpenAIModel(modelRegistry: ModelRegistry, modelId: string): Model<any> {
  const model = modelRegistry.find("openai", modelId);
  if (!model) {
    throw new Error(`OpenAI model definition not found: ${modelId}`);
  }
  if (!modelRegistry.hasConfiguredAuth(model)) {
    throw new Error(`No configured auth for openai/${modelId}. Set OPENAI_API_KEY first.`);
  }
  return model;
}

export function createOutputDir(tmpRoot: string, repoRoot: string): string {
  const repoName = sanitizePathPart(path.basename(repoRoot) || "repo");
  const outputDir = path.join(path.resolve(tmpRoot), formatTimestamp(new Date()), repoName);
  mkdirSync(outputDir, { recursive: true });
  mkdirSync(path.join(outputDir, "reviews"), { recursive: true });
  return outputDir;
}
