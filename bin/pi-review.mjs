#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { statSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import {
  AuthStorage,
  createAgentSession,
  ModelRegistry,
  SessionManager,
} from "@mariozechner/pi-coding-agent";

function getTargetCwd() {
  const inputPath = process.argv[2];
  if (!inputPath) {
    return process.cwd();
  }

  const targetPath = path.resolve(inputPath);
  try {
    if (!statSync(targetPath).isDirectory()) {
      throw new Error("not a directory");
    }
  } catch {
    console.error(`Target path is not a directory: ${targetPath}`);
    process.exit(1);
  }

  return targetPath;
}

function runGit(cwd, args) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function ensureGitRepository(cwd) {
  try {
    runGit(cwd, ["rev-parse", "--show-toplevel"]);
  } catch {
    console.error(`Target directory is not a git repository: ${cwd}`);
    process.exit(1);
  }
}

function getDiffSections(cwd) {
  const sections = [];

  const stagedDiff = runGit(cwd, [
    "diff",
    "--cached",
    "--no-ext-diff",
    "--patch",
    "--submodule=diff",
  ]);
  if (stagedDiff) {
    sections.push(["# Staged changes", stagedDiff].join("\n\n"));
  }

  const unstagedDiff = runGit(cwd, [
    "diff",
    "--no-ext-diff",
    "--patch",
    "--submodule=diff",
  ]);
  if (unstagedDiff) {
    sections.push(["# Unstaged changes", unstagedDiff].join("\n\n"));
  }

  return sections;
}

function buildPrompt(diffText) {
  return [
    "以下は git diff の結果です。コードレビューだけをしてください。",
    "実装や修正はせず、指摘のみを返してください。",
    "優先順位は、バグ、仕様逸脱、回帰、セキュリティ問題、欠けているテストです。",
    "回答は日本語で、重要度が高い順に並べてください。",
    "各指摘には可能な範囲でファイル名と理由を含めてください。",
    "問題が見つからない場合は `No findings` とだけ返してください。",
    "",
    "<git-diff>",
    diffText,
    "</git-diff>",
  ].join("\n");
}

async function main() {
  const targetCwd = getTargetCwd();
  ensureGitRepository(targetCwd);

  const diffSections = getDiffSections(targetCwd);
  if (diffSections.length === 0) {
    console.error("No staged or unstaged diff found.");
    process.exit(1);
  }

  const authStorage = AuthStorage.create();
  const modelRegistry = ModelRegistry.create(authStorage);
  const { session } = await createAgentSession({
    authStorage,
    modelRegistry,
    sessionManager: SessionManager.inMemory(),
    tools: [],
    thinkingLevel: "off",
    cwd: targetCwd,
  });

  let sawText = false;
  session.subscribe((event) => {
    if (
      event.type === "message_update" &&
      event.assistantMessageEvent.type === "text_delta"
    ) {
      sawText = true;
      process.stdout.write(event.assistantMessageEvent.delta);
    }
  });

  try {
    const prompt = buildPrompt(diffSections.join("\n\n"));
    await session.prompt(prompt);
    if (sawText) {
      process.stdout.write("\n");
    }
  } finally {
    session.dispose();
  }
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Review failed: ${message}`);
  process.exit(1);
});
