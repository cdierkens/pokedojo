/**
 * Effect Schemas for Firestore document decoding.
 * These are the source of truth for data shapes stored in Firestore.
 * Types are derived from schemas — never hand-written.
 */
import * as S from "effect/Schema";

/**
 * Schema for scenario documents stored in Firestore.
 * The actual DecisionScenario fields (steps, title, etc.) are at top level,
 * along with metadata fields added by the seed/write process.
 */
export const ScenarioDocSchema = S.Struct({
  _id: S.String,
  description: S.optional(S.String),
  environment: S.optional(S.Literal("dev", "prod")),
  gymSlug: S.String,
  order: S.optional(S.Number),
  slug: S.String,
  status: S.optional(S.Literal("approved", "draft", "rejected")),
  steps: S.optional(S.Array(S.Unknown)),
  title: S.optional(S.String),
  version: S.optional(S.Number),
});

export type ScenarioDoc = S.Schema.Type<typeof ScenarioDocSchema>;

/**
 * Schema for user progress documents stored in Firestore.
 */
export const UserProgressDocSchema = S.Struct({
  completed: S.Boolean,
  completedAt: S.NullOr(S.Unknown),
  environment: S.optional(S.Literal("dev", "prod")),
  scenarioSlug: S.String,
  sessionId: S.String,
  snapshot: S.NullOr(S.Unknown),
});

export type UserProgressDoc = S.Schema.Type<typeof UserProgressDocSchema>;

/**
 * Decode raw Firestore data into a ScenarioDoc.
 * Ignores excess properties (e.g. _seededAt, createdAt).
 */
export const decodeScenarioDoc = S.decodeUnknownSync(ScenarioDocSchema, { onExcessProperty: "ignore" });

/**
 * Decode raw Firestore data into a UserProgressDoc.
 * Ignores excess properties (e.g. updatedAt).
 */
export const decodeUserProgressDoc = S.decodeUnknownSync(UserProgressDocSchema, { onExcessProperty: "ignore" });
