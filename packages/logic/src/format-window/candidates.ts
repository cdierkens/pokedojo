import type { Decklist } from "@pokedojo/types";

import { fittingWindows, normalizeDecklist, parseDecklist } from "@dierkens.dev/ptcg-decklist-tools";
import { catalog } from "@dierkens.dev/ptcg-decklist-tools/data";

import { serializeDecklist } from "../decklist/serialize.js";
import { normalizeFormatLabel } from "../ruleset/ruleset.js";

/**
 * Candidate labels for a saved decklist. Empty or unresolved decklists yield
 * an empty list. Only storable BASE-LATEST labels are returned, newest base
 * first.
 */
export function formatCandidates(decklist: Decklist): string[] {
  const parsed = parseDecklist(serializeDecklist(decklist));
  if (!parsed.ok) return [];

  const normalized = normalizeDecklist(parsed.value, { catalog });
  if (!normalized.ok) return [];

  return fittingWindows(normalized.value)
    .map((window) => window.label)
    .reverse()
    .filter((label) => normalizeFormatLabel(label) !== null);
}
