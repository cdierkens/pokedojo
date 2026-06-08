/**
 * Archetype Profiler pipeline params — validated at pipeline entry.
 */
import * as S from "effect/Schema";

export const ArchetypeProfilerParamsSchema = S.Struct({
  coreThreshold: S.optionalWith(S.Number, { default: () => 0.9 }),
  force: S.optionalWith(S.Boolean, { default: () => false }),
  formatStart: S.optionalWith(S.String, { default: () => "2025-09-01" }),
  halfLife: S.optionalWith(S.Number, { default: () => 60 }),
  liftThreshold: S.optionalWith(S.Number, { default: () => 2.0 }),
  minWeightedLists: S.optionalWith(S.Number, { default: () => 20 }),
  since: S.optional(S.String),
});

export type ArchetypeProfilerParams = S.Schema.Type<typeof ArchetypeProfilerParamsSchema>;
