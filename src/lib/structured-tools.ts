import { defineTool } from "@mariozechner/pi-coding-agent";
import {
  MERGE_STRUCTURED_OUTPUT_SCHEMA,
  REVIEWER_STRUCTURED_OUTPUT_SCHEMA,
} from "./types.js";

export function createReviewerStructuredTool() {
  return defineTool({
    name: "emit_review_comments",
    label: "Emit Review Comments",
    description: "Return the final structured review comments for this reviewer.",
    promptSnippet: "Emit final review comments as a terminating tool call",
    promptGuidelines: [
      "Use emit_review_comments as the final action after collecting enough evidence.",
      "emit_review_comments must be the final step for this review turn.",
    ],
    parameters: REVIEWER_STRUCTURED_OUTPUT_SCHEMA,
    async execute(_toolCallId, params) {
      return {
        content: [{ type: "text", text: `Stored ${params.comments.length} review comments.` }],
        details: params,
        terminate: true,
      };
    },
  });
}

export function createMergeStructuredTool() {
  return defineTool({
    name: "emit_merged_comments",
    label: "Emit Merged Comments",
    description: "Return the final merged difit comments.",
    promptSnippet: "Emit final merged comments as a terminating tool call",
    promptGuidelines: [
      "Use emit_merged_comments as the final action after merging reviewer comments.",
      "emit_merged_comments must be the final step for this merge turn.",
    ],
    parameters: MERGE_STRUCTURED_OUTPUT_SCHEMA,
    async execute(_toolCallId, params) {
      return {
        content: [{ type: "text", text: `Stored ${params.comments.length} merged comments.` }],
        details: params,
        terminate: true,
      };
    },
  });
}
