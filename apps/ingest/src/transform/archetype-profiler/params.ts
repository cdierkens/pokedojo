/**
 * Archetype Profiler pipeline params — single source of truth for all defaults.
 *
 * Passes import DEFAULTS from here rather than hardcoding their own.
 */
import * as S from "effect/Schema";

export const ArchetypeProfilerParamsSchema = S.Struct({
  coreThreshold: S.optionalWith(S.Number, { default: () => 0.85 }),
  force: S.optionalWith(S.Boolean, { default: () => false }),
  formatStart: S.optionalWith(S.String, { default: () => "2025-09-01" }),
  halfLife: S.optionalWith(S.Number, { default: () => 60 }),
  liftThreshold: S.optionalWith(S.Number, { default: () => 1.5 }),
  maxInclusion: S.optionalWith(S.Number, { default: () => 0.90 }),
  minInclusion: S.optionalWith(S.Number, { default: () => 0.10 }),
  minWeightedLists: S.optionalWith(S.Number, { default: () => 20 }),
  since: S.optional(S.String),
});

export type ArchetypeProfilerParams = S.Schema.Type<typeof ArchetypeProfilerParamsSchema>;

/** Resolved defaults — import these in passes instead of hardcoding */
export const DEFAULTS = {
  coreThreshold: 0.85,
  formatStart: "2025-09-01",
  halfLife: 60,
  liftThreshold: 1.5,
  maxInclusion: 0.90,
  minInclusion: 0.10,
  minWeightedLists: 20,
} as const;
