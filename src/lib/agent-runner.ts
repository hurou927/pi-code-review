import type { Model } from "@mariozechner/pi-ai";
import {
  AuthStorage,
  createAgentSession,
  type ToolDefinition,
  ModelRegistry,
  SessionManager,
} from "@mariozechner/pi-coding-agent";
import { sessionLog } from "./logging.js";
import type { AgentRunResult, DebugWriter, StructuredPayload } from "./types.js";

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
  let structuredPayload: StructuredPayload | undefined;

  session.subscribe((event: any) => {
    debugWriter?.({
      session: sessionLabel,
      event,
    });

    switch (event.type) {
      case "turn_start":
        sessionLog(sessionLabel, "turn started");
        break;
      case "turn_end":
        sessionLog(sessionLabel, "turn finished");
        break;
      case "tool_execution_start":
        sawToolExecution = true;
        sessionLog(sessionLabel, `tool start: ${event.toolName}`);
        break;
      case "tool_execution_end":
        sessionLog(sessionLabel, `tool end: ${event.toolName} (${event.isError ? "error" : "ok"})`);
        if (!event.isError && structuredToolName && event.toolName === structuredToolName) {
          structuredPayload = event.result?.details as StructuredPayload | undefined;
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
