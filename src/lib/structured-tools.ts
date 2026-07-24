import { defineTool } from "@earendil-works/pi-coding-agent";
import type { TSchema } from "typebox";

export function createReviewerStructuredTool(parameters: TSchema) {
  return defineTool({
    name: "emit_review_payload",
    label: "Emit Review Payload",
    description: "Return the final structured review payload for this reviewer.",
    promptSnippet: "Emit the final structured review payload as a terminating tool call",
    promptGuidelines: [
      "Use emit_review_payload as the final action after collecting enough evidence.",
      "emit_review_payload must be the final step for this review turn.",
    ],
    parameters,
    async execute(_toolCallId, params) {
      return {
        content: [{ type: "text", text: "Stored structured reviewer payload." }],
        details: params,
        terminate: true,
      };
    },
  });
}

export function createMergeStructuredTool(parameters: TSchema) {
  return defineTool({
    name: "emit_merged_payload",
    label: "Emit Merged Payload",
    description: "Return the final merged review payload.",
    promptSnippet: "Emit the final merged payload as a terminating tool call",
    promptGuidelines: [
      "Use emit_merged_payload as the final action after merging reviewer outputs.",
      "emit_merged_payload must be the final step for this merge turn.",
    ],
    parameters,
    async execute(_toolCallId, params) {
      return {
        content: [{ type: "text", text: "Stored structured merged payload." }],
        details: params,
        terminate: true,
      };
    },
  });
}
