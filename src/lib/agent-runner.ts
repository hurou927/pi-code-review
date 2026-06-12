import type { Model } from "@mariozechner/pi-ai";
import {
  AuthStorage,
  createAgentSession,
  type ToolDefinition,
  ModelRegistry,
  SessionManager,
} from "@mariozechner/pi-coding-agent";
import { sessionLog } from "./logging.js";
import type { AgentRunResult, DebugWriter, ReviewPayload } from "./types.js";

const PRIORITY_KEYS = ["command", "file_path", "path", "pattern", "query", "glob"];

function formatToolArgs(args: unknown): string {
  if (!args || typeof args !== "object") return "";
  const obj = args as Record<string, unknown>;
  for (const key of PRIORITY_KEYS) {
    if (key in obj && typeof obj[key] === "string") {
      const val = obj[key] as string;
      const truncated = val.length > 60 ? `${val.slice(0, 57)}...` : val;
      return `(${key}: ${truncated})`;
    }
  }
  const firstKey = Object.keys(obj)[0];
  if (firstKey && typeof obj[firstKey] === "string") {
    const val = obj[firstKey] as string;
    const truncated = val.length > 60 ? `${val.slice(0, 57)}...` : val;
    return `(${firstKey}: ${truncated})`;
  }
  return "";
}

export async function runAgentSession(params: {
  sessionLabel: string;
  cwd: string;
  model: Model<any>;
  authStorage: AuthStorage;
  modelRegistry: ModelRegistry;
  prompt: string;
  tools: string[];
  requireToolUse: boolean;
  thinkingLevel: "off" | "low" | "medium" | "high";
  debugWriter: DebugWriter;
  customTools?: ToolDefinition[];
  structuredToolName?: string;
}): Promise<AgentRunResult> {
  const {
    sessionLabel,
    cwd,
    model,
    authStorage,
    modelRegistry,
    prompt,
    tools,
    requireToolUse,
    thinkingLevel,
    debugWriter,
    customTools,
    structuredToolName,
  } = params;

  sessionLog(sessionLabel, `creating session with ${model.provider}/${model.id}`);
  const { session } = await createAgentSession({
    cwd,
    model,
    authStorage,
    modelRegistry,
    sessionManager: SessionManager.inMemory(cwd),
    tools,
    customTools,
    thinkingLevel,
  });

  debugWriter?.({
    session: sessionLabel,
    type: "session_created",
    sessionId: session.sessionId,
    model: `${model.provider}/${model.id}`,
    tools,
  });

  let text = "";
  let sawToolExecution = false;
  let structuredPayload: ReviewPayload | undefined;

  session.subscribe((event: any) => {
    debugWriter?.({
      session: sessionLabel,
      event,
    });

    switch (event.type) {
      case "turn_start":
        sessionLog(sessionLabel, "turn started");
        break;
      case "tool_execution_start": {
        sawToolExecution = true;
        const argSummary = formatToolArgs(event.args);
        sessionLog(sessionLabel, `tool: ${event.toolName}${argSummary ? ` ${argSummary}` : ""}`);
        break;
      }
      case "tool_execution_end":
        if (!event.isError && structuredToolName && event.toolName === structuredToolName) {
          structuredPayload = event.result?.details as ReviewPayload | undefined;
        }
        break;
      case "message_update":
        if (event.assistantMessageEvent?.type === "text_delta") {
          text += event.assistantMessageEvent.delta;
        }
        break;
      default:
        break;
    }
  });

  try {
    debugWriter?.({
      session: sessionLabel,
      type: "prompt",
      text: prompt,
    });
    await session.prompt(prompt);
  } finally {
    session.dispose();
  }

  if (requireToolUse && !sawToolExecution) {
    throw new Error("The model completed a turn without invoking any tool.");
  }

  return {
    sessionId: session.sessionId,
    text: text.trim(),
    sawToolExecution,
    structuredPayload,
  };
}
