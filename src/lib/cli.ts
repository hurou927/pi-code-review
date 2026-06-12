import os from "node:os";
import path from "node:path";
import { Command } from "commander";
import type { CliOptions } from "./types.js";

export function parseArgs(argv: string[]): CliOptions {
  const defaultBaseRef = process.env.PI_REVIEW_BASE_REF ?? "main";
  const defaultModelId = process.env.PI_REVIEW_MODEL ?? "gpt-5.4";
  const defaultMergeModelId = process.env.PI_REVIEW_MERGE_MODEL ?? defaultModelId;
  const defaultTmpRoot = process.env.PI_REVIEW_TMP_ROOT ?? path.join(os.tmpdir(), "pi-review");
  const defaultPerspectives = process.env.PI_REVIEW_PERSPECTIVES ?? "";
  const defaultConfigRoot = process.env.PI_REVIEW_CONFIG_ROOT?.trim() || undefined;

  const program = new Command();
  program
    .name("pi-review")
    .argument("[repoPath]", "Git repository path to review")
    .option(
      "-n, --parallel <count>",
      "maximum number of concurrent review agents",
      (value: string) => Number.parseInt(value, 10),
      3,
    )
    .option("--base <ref>", "base branch/ref for three-dot diff against HEAD", defaultBaseRef)
    .option("--model <id>", "OpenAI model id for reviewers", defaultModelId)
    .option("--merge-model <id>", "OpenAI model id for the merge agent", defaultMergeModelId)
    .option("--tmp-dir <path>", "temp root for outputs", defaultTmpRoot)
    .option(
      "--config-root <path>",
      "directory containing perspectives.json and prompt templates",
      defaultConfigRoot,
    )
    .option(
      "--perspectives <ids>",
      "comma-separated perspective ids; default is all configured perspectives",
      defaultPerspectives,
    )
    .option("--doc <pathOrUrl>", "optional design doc path or URL to include in prompts")
    .addHelpText(
      "after",
      [
        "",
        "Environment:",
        "  OPENAI_API_KEY            OpenAI API key used by the Pi SDK",
        "  PI_REVIEW_BASE_REF        Default base ref for branch diff",
        "  PI_REVIEW_MODEL           Default reviewer model override",
        "  PI_REVIEW_MERGE_MODEL     Default merge model override",
        "  PI_REVIEW_TMP_ROOT        Default temp output root",
        "  PI_REVIEW_CONFIG_ROOT     Review config directory override",
        "  PI_REVIEW_PERSPECTIVES    Default perspective id list (comma-separated)",
        "  PI_REVIEW_DEBUG_LOG       Optional compact JSONL debug log path",
        "  PI_REVIEW_DEBUG_RAW=1     Write raw event payloads instead of compact summaries",
      ].join("\n"),
    );

  program.parse(argv, { from: "user" });
  const parsed = program.opts<{
    parallel: number;
    base: string;
      model: string;
      mergeModel: string;
      tmpDir: string;
      configRoot?: string;
      perspectives: string;
      doc?: string;
    }>();
  const [repoPath] = program.processedArgs as [string | undefined];

  const options: CliOptions = {
    repoPath,
    parallel: parsed.parallel,
    baseRef: parsed.base,
    modelId: parsed.model,
    mergeModelId: parsed.mergeModel,
    tmpRoot: path.resolve(parsed.tmpDir),
    configRoot: parsed.configRoot?.trim() ? path.resolve(parsed.configRoot) : undefined,
    perspectives: parsed.perspectives
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean),
    docPathOrUrl: parsed.doc?.trim() || undefined,
  };

  if (!Number.isInteger(options.parallel) || options.parallel < 1) {
    throw new Error("--parallel must be an integer >= 1");
  }

  return options;
}
