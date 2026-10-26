import type { Decklist } from "@pokedojo/types";

import { fittingWindows, normalizeDecklist, parseDecklist } from "@dierkens.dev/ptcg-decklist-tools";
import { catalog } from "@dierkens.dev/ptcg-decklist-tools/data";

import { serializeDecklist } from "../decklist/serialize.js";
import { normalizeFormatLabel } from "../ruleset/ruleset.js";

const oldestEra = (decklist: Decklist): string | undefined => {
  const setByCode = new Map(catalog.sets.map((set) => [set.liveCode.toUpperCase(), set]));
  let oldest: undefined | { readonly era: string; readonly order: number };
  for (const section of decklist.sections) {
    for (const entry of section.entries) {
      const set = setByCode.get(entry.ref.setCode.toUpperCase());
      if (set !== undefined && (oldest === undefined || set.order < oldest.order)) {
        oldest = { era: set.era, order: set.order };
      }
    }
  }
  return oldest?.era;
};

/**
 * Candidate labels for a saved decklist. Empty or unresolved decklists yield
 * an empty list. Candidates use the oldest card's era, are newest base first,
 * and only include storable BASE-LATEST labels.
 */
export function formatCandidates(decklist: Decklist): string[] {
  const parsed = parseDecklist(serializeDecklist(decklist));
  if (!parsed.ok) return [];

  const normalized = normalizeDecklist(parsed.value, { catalog });
  if (!normalized.ok) return [];

  const era = oldestEra(decklist);
  return fittingWindows(normalized.value, era === undefined ? {} : { era })
    .map((window) => window.label)
    .reverse()
    .map(normalizeFormatLabel)
    .filter((label): label is string => label !== null);
}
