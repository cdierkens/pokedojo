import * as S from "effect/Schema";

/**
 * Standard-format rotation dates keyed by the oldest set that stayed legal.
 * A format label like "TEF-PBL" starts at FORMAT_ROTATIONS.TEF, never at the
 * set's release date. Add a row each spring when the new rotation is announced.
 * Evidence: Limitless official-event format labels read SVI-* through 2026-04-04
 * and TEF-* from 2026-04-25; Play! Pokémon rotates on a Friday (2025-04-11).
 */
export const FORMAT_ROTATIONS: Record<string, string> = {
  SVI: "2025-04-11",
  TEF: "2026-04-10",
};

/** Rotation table is treated as stale once the latest known rotation is older than this. */
const ROTATION_MAX_AGE_DAYS = 400;

export const ArchetypeProfilerParamsSchema = S.Struct({
  coreThreshold: S.optionalWith(S.Number, { default: () => 0.85 }),
  force: S.optionalWith(S.Boolean, { default: () => false }),
  /** Detected format label, e.g. "TEF-PBL". Resolves the window via FORMAT_ROTATIONS. */
  format: S.optional(S.String),
  /** Explicit ISO date override for the window start. */
  formatStart: S.optional(S.String),
  halfLife: S.optionalWith(S.Number, { default: () => 60 }),
  minDistinctLists: S.optionalWith(S.Number, { default: () => 10 }),
  since: S.optional(S.String),
  /** Rolling window length used only when no rotation date applies. */
  windowDays: S.optionalWith(S.Number, { default: () => 90 }),
});

export type ArchetypeProfilerParams = S.Schema.Type<typeof ArchetypeProfilerParamsSchema>;

export const DEFAULTS = {
  coreThreshold: 0.85,
  halfLife: 60,
  minDistinctLists: 10,
  windowDays: 90,
} as const;

export interface FormatWindow {
  readonly basis: "override" | "rolling" | "rotation";
  /** ISO date (YYYY-MM-DD); decklists dated before this are excluded. */
  readonly start: string;
}

const DAY_MS = 86_400_000;

/**
 * Resolve the tournament-date window for the current Standard format.
 * Precedence: explicit override → rotation for the detected format's oldest
 * set → most recent known rotation → rolling `windowDays` window.
 */
export function resolveFormatWindow(opts: {
  readonly format?: string;
  readonly formatStart?: string;
  readonly now: Date;
  readonly windowDays?: number;
}): FormatWindow {
  if (opts.formatStart) return { basis: "override", start: opts.formatStart };

  const firstSet = opts.format?.split("-")[0];
  const bySet = firstSet ? FORMAT_ROTATIONS[firstSet] : undefined;
  if (bySet) return { basis: "rotation", start: bySet };

  const latest = latestRotationOnOrBefore(opts.now);
  if (latest) {
    const ageDays = (opts.now.getTime() - new Date(latest).getTime()) / DAY_MS;
    if (ageDays <= ROTATION_MAX_AGE_DAYS) return { basis: "rotation", start: latest };
  }

  const windowDays = opts.windowDays ?? DEFAULTS.windowDays;
  return { basis: "rolling", start: isoDate(new Date(opts.now.getTime() - windowDays * DAY_MS)) };
}

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function latestRotationOnOrBefore(now: Date): string | undefined {
  const today = isoDate(now);
  return Object.values(FORMAT_ROTATIONS)
    .filter((date) => date <= today)
    .sort()
    .at(-1);
}
