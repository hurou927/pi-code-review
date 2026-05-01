import { chmodSync, writeFileSync } from "node:fs";
import path from "node:path";
import { shellQuote } from "./repo.js";
import type { DiffComment } from "./types.js";

export function writeJson(filePath: string, value: unknown): void {
  writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

export function writeText(filePath: string, value: string): void {
  writeFileSync(filePath, value.endsWith("\n") ? value : `${value}\n`, "utf8");
}

export function createDifitCommandArtifacts(
  repoRoot: string,
  outputDir: string,
  comments: DiffComment[],
  baseRef: string,
): { command: string; scriptPath: string; commentsPath: string } {
  const commentsPath = path.join(outputDir, "merged-comments.json");
  const scriptPath = path.join(outputDir, "run-difit.sh");

  writeJson(commentsPath, comments);
  writeText(
    scriptPath,
    [
      "#!/usr/bin/env bash",
      "set -euo pipefail",
      `cd ${shellQuote(repoRoot)}`,
      `exec difit HEAD ${shellQuote(baseRef)} --merge-base --comment \"$(tr -d '\\n' < ${shellQuote(commentsPath)})\"`,
    ].join("\n"),
  );
  chmodSync(scriptPath, 0o755);

  return {
    command: `bash ${shellQuote(scriptPath)}`,
    scriptPath,
    commentsPath,
  };
}
