import * as S from "effect/Schema";

export const FORMAT_SET_STARTS: Record<string, string> = {
  "30C": "2026-09-16",
  ASC: "2026-01-30",
  BLK: "2025-07-17",
  CRI: "2026-05-22",
  JTG: "2025-09-12",
  MEG: "2025-09-26",
  PBL: "2026-07-17",
  PFL: "2025-11-14",
  POR: "2026-03-27",
  PRE: "2025-01-17",
  RIV: "2025-12-05",
  SCR: "2024-09-13",
  SFA: "2024-08-02",
  SSP: "2024-11-08",
  SV5: "2025-03-28",
  TEF: "2024-03-22",
  TWM: "2024-06-21",
  WHT: "2025-07-17",
};

export const ArchetypeProfilerParamsSchema = S.Struct({
  coreThreshold: S.optionalWith(S.Number, { default: () => 0.85 }),
  force: S.optionalWith(S.Boolean, { default: () => false }),
  formatStart: S.optionalWith(S.String, { default: () => "2025-09-01" }),
  halfLife: S.optionalWith(S.Number, { default: () => 60 }),
  minDistinctLists: S.optionalWith(S.Number, { default: () => 10 }),
  since: S.optional(S.String),
});

export type ArchetypeProfilerParams = S.Schema.Type<typeof ArchetypeProfilerParamsSchema>;

export const DEFAULTS = {
  coreThreshold: 0.85,
  formatStart: "2025-09-01",
  halfLife: 60,
  minDistinctLists: 10,
} as const;

export function deriveFormatStart(format: string): string {
  const firstSet = format.split("-")[0];
  if (!firstSet) return DEFAULTS.formatStart;
  return FORMAT_SET_STARTS[firstSet] ?? DEFAULTS.formatStart;
}
