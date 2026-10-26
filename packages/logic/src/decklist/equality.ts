import type { Decklist, DecklistEntry } from "@pokedojo/types";

const entryKey = (entry: DecklistEntry): string =>
  [entry.count, entry.name, entry.ref.setCode, entry.ref.collectorNumber].join("\u0000");

const canonical = (decklist: Decklist): string => {
  const entriesByType = new Map<string, string[]>();
  for (const section of decklist.sections) {
    const entries = entriesByType.get(section.type) ?? [];
    entries.push(...section.entries.map(entryKey));
    entriesByType.set(section.type, entries);
  }
  return [...entriesByType.entries()]
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([type, entries]) => `${type}\u0000${[...entries].sort().join("\u0001")}`)
    .join("\u0002");
};

/** Order-insensitive structured comparison; duplicate sections merge. */
export const decklistsEqual = (left: Decklist, right: Decklist): boolean =>
  canonical(left) === canonical(right);
