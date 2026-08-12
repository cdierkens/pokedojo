import * as S from "effect/Schema";

export const FORMAT_SET_STARTS: Record<string, string> = {
  TEF: "2024-03-22",
  TWM: "2024-06-21",
  SFA: "2024-08-02",
  SCR: "2024-09-13",
  SSP: "2024-11-08",
  PRE: "2025-01-17",
  SV5: "2025-03-28",
  CRI: "2025-06-20",
  JTG: "2025-09-12",
  RIV: "2025-12-05",
};

export const ArchetypeProfilerParamsSchema = S.Struct({
  coreThreshold: S.optionalWith(S.Number, { default: () => 0.85 }),
  force: S.optionalWith(S.Boolean, { default: () => false }),
  formatStart: S.optionalWith(S.String, { default: () => "2025-09-01" }),
  halfLife: S.optionalWith(S.Number, { default: () => 60 }),
  minWeightedLists: S.optionalWith(S.Number, { default: () => 5 }),
  since: S.optional(S.String),
});

export type ArchetypeProfilerParams = S.Schema.Type<typeof ArchetypeProfilerParamsSchema>;

export const DEFAULTS = {
  coreThreshold: 0.85,
  formatStart: "2025-09-01",
  halfLife: 60,
  minWeightedLists: 5,
} as const;

export function deriveFormatStart(format: string): string {
  const firstSet = format.split("-")[0];
  if (!firstSet) return DEFAULTS.formatStart;
  return FORMAT_SET_STARTS[firstSet] ?? DEFAULTS.formatStart;
}
