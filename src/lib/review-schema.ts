import { Type, type Static, type TSchema } from "typebox";
import type { PerspectiveDefinition } from "./types.js";

function stringEnum(values: string[]): TSchema {
  if (values.length === 0) {
    return Type.String();
  }
  if (values.length === 1) {
    return Type.Literal(values[0]);
  }
  return Type.Union(values.map((value) => Type.Literal(value)));
}

function buildFindingSchema(perspectiveIds: string[]): TSchema {
  return Type.Object(
    {
      id: Type.String({ minLength: 1 }),
      title: Type.String({ minLength: 1 }),
      body: Type.String({ minLength: 1 }),
      priority: Type.Union([
        Type.Literal(0),
        Type.Literal(1),
        Type.Literal(2),
        Type.Literal(3),
      ]),
      source: Type.Union([Type.Literal("spec"), Type.Literal("code")]),
      sourcePerspective: Type.Array(stringEnum(perspectiveIds), { minItems: 1, maxItems: perspectiveIds.length }),
      codeLocation: Type.Object(
        {
          filePath: Type.String({ minLength: 1 }),
          line: Type.Integer({ minimum: 1 }),
          side: Type.Literal("new"),
        },
        { additionalProperties: false },
      ),
    },
    { additionalProperties: false },
  );
}

function buildCheckSchema(perspectiveIds: string[]): TSchema {
  return Type.Object(
    {
      status: Type.Union([Type.Literal("ok"), Type.Literal("finding"), Type.Literal("na")]),
      note: Type.String({ minLength: 1 }),
      findings: Type.Array(buildFindingSchema(perspectiveIds), { maxItems: 8 }),
    },
    { additionalProperties: false },
  );
}

export function buildReviewPayloadSchema(perspectives: PerspectiveDefinition[]): TSchema {
  const perspectiveIds = perspectives.map((perspective) => perspective.id);
  const checkEntries = perspectives.flatMap((perspective) => perspective.checks);
  const checksProperties = Object.fromEntries(
    checkEntries.map((check) => [check.id, buildCheckSchema(perspectiveIds)]),
  );

  return Type.Object(
    {
      perspectiveIds: Type.Array(stringEnum(perspectiveIds), {
        minItems: 1,
        maxItems: perspectiveIds.length,
        uniqueItems: true,
      }),
      checks: Type.Object(checksProperties, { additionalProperties: false }),
      additionalFindings: Type.Array(buildFindingSchema(perspectiveIds), { maxItems: 12 }),
      mergeRecommendation: Type.Union([
        Type.Literal("approve"),
        Type.Literal("comment"),
        Type.Literal("request_changes"),
      ]),
      verdictReason: Type.String({ minLength: 1 }),
      summaryPoints: Type.Array(Type.String({ minLength: 1 }), { maxItems: 6 }),
    },
    { additionalProperties: false },
  );
}

export type StructuredReviewPayload = Static<ReturnType<typeof buildReviewPayloadSchema>>;
