import type { FormatWindowDoc } from "@pokedojo/types";

/** The current window is considered stale after 14 days without an ingest update. */
export const FORMAT_WINDOW_STALE_MS = 14 * 24 * 60 * 60 * 1000;

export type FormatWindowStatus = "available" | "missing" | "stale";

/**
 * Missing means no ingest-owned document. Available means the document is
 * within the 14-day freshness window (the edge is inclusive); stale means it
 * is older but still usable as the last known value.
 */
export function formatWindowStatus(
  doc: FormatWindowDoc | null,
  now: Date,
): FormatWindowStatus {
  if (doc === null) return "missing";
  const age = now.getTime() - Date.parse(doc.fetchedAt);
  if (!Number.isFinite(age)) return "stale";
  return age > FORMAT_WINDOW_STALE_MS ? "stale" : "available";
}
