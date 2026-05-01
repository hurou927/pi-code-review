import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import type { DebugWriter } from "./types.js";

export function log(message: string): void {
  process.stderr.write(`[pi-review] ${message}\n`);
}

export function sessionLog(sessionLabel: string, message: string): void {
  log(`[${sessionLabel}] ${message}`);
}

export function stepLog(step: string, message: string): void {
  log(`[step:${step}] ${message}`);
}

export function truncate(value: string, maxLength = 180): string {
  return value.length <= maxLength ? value : `${value.slice(0, maxLength)}...`;
}

export function createDebugWriter(): DebugWriter {
  const debugLogPath = process.env.PI_REVIEW_DEBUG_LOG;
  if (!debugLogPath) {
    return null;
  }

  const resolvedPath = path.resolve(debugLogPath);
  const rawMode = process.env.PI_REVIEW_DEBUG_RAW === "1";
  mkdirSync(path.dirname(resolvedPath), { recursive: true });
  log(`debug event log: ${resolvedPath}${rawMode ? " (raw)" : " (compact)"}`);

  return (entry: Record<string, unknown>) => {
    const payload = rawMode ? entry : summarizeDebugEntry(entry);
    appendFileSync(resolvedPath, `${JSON.stringify(payload)}\n`, "utf8");
  };
}

function summarizeDebugEntry(entry: Record<string, unknown>): Record<string, unknown> {
  const session = typeof entry.session === "string" ? entry.session : undefined;

  if (entry.type === "session_created") {
    return {
      session,
      type: entry.type,
      sessionId: entry.sessionId,
      model: entry.model,
      tools: entry.tools,
    };
  }

  if (entry.type === "prompt") {
    return {
      session,
      type: entry.type,
      text: typeof entry.text === "string" ? truncate(entry.text, 400) : entry.text,
    };
  }

  const event = entry.event as
    | {
        type?: string;
        toolName?: string;
        args?: unknown;
        isError?: boolean;
        assistantMessageEvent?: { type?: string; delta?: string };
      }
    | undefined;
  if (!event || typeof event.type !== "string") {
    return entry;
  }

  switch (event.type) {
    case "agent_start":
    case "agent_end":
    case "turn_start":
    case "turn_end":
    case "message_start":
    case "message_end":
      return { session, type: event.type };
    case "tool_execution_start":
      return { session, type: event.type, toolName: event.toolName, args: event.args };
    case "tool_execution_end":
      return {
        session,
        type: event.type,
        toolName: event.toolName,
        isError: event.isError,
      };
    case "message_update":
      return {
        session,
        type: event.type,
        assistantMessageEventType: event.assistantMessageEvent?.type,
        delta:
          typeof event.assistantMessageEvent?.delta === "string"
            ? truncate(event.assistantMessageEvent.delta, 120)
            : undefined,
      };
    default:
      return { session, type: event.type };
  }
}
