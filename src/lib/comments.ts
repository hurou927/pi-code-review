import path from "node:path";
import type { DiffComment, StructuredPayload } from "./types.js";

export function normalizeComment(input: unknown): DiffComment {
  if (!input || typeof input !== "object") {
    throw new Error("Comment is not an object");
  }

  const record = input as Record<string, unknown>;
  const type = record.type;
  const filePath = record.filePath;
  const position = record.position;
  const body = record.body;

  if (type !== "thread" && type !== "reply") {
    throw new Error("Comment type must be thread or reply");
  }
  if (typeof filePath !== "string" || filePath.trim().length === 0) {
    throw new Error("filePath must be a non-empty string");
  }
  if (path.isAbsolute(filePath)) {
    throw new Error("filePath must be relative");
  }
  if (!position || typeof position !== "object") {
    throw new Error("position must be an object");
  }
  const positionRecord = position as Record<string, unknown>;
  const side = positionRecord.side;
  const line = positionRecord.line;
  if (side !== "new" && side !== "old") {
    throw new Error("position.side must be new or old");
  }
  const lineNumber = Number(line);
  if (!Number.isInteger(lineNumber) || lineNumber < 1) {
    throw new Error("position.line must be an integer >= 1");
  }
  if (typeof body !== "string" || body.trim().length === 0) {
    throw new Error("body must be a non-empty string");
  }

  return {
    type,
    filePath: filePath.replaceAll("\\", "/"),
    position: {
      side,
      line: lineNumber,
    },
    body: body.trim(),
  };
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

export function commentsFromStructuredPayload(payload: StructuredPayload | undefined): DiffComment[] {
  if (!payload || !Array.isArray(payload.comments)) {
    throw new Error("Structured output tool did not return comments");
  }
  return dedupeComments(payload.comments.map(normalizeComment));
}
