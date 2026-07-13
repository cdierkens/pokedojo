/**
 * Maps a source label (e.g., "YouTube", "r/pkmntcg", "PokéBeach") to
 * a call-to-action verb used in highlight rendering.
 */

const DISCUSS_LABELS = new Set(["r/pkmntcg", "Twitter", "Reddit"]);
const WATCH_LABELS = new Set(["YouTube"]);

export type HighlightVerb = "Discuss" | "Read" | "Watch";

export function highlightVerb(label: string): HighlightVerb {
  if (WATCH_LABELS.has(label)) return "Watch";
  if (DISCUSS_LABELS.has(label)) return "Discuss";
  // Heuristics for label variants
  if (/youtube/i.test(label)) return "Watch";
  if (/reddit|twitter|discord/i.test(label)) return "Discuss";
  return "Read";
}
