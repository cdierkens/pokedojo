import type { Decklist, DecklistEntry, DecklistSection } from "@pokedojo/types";

import type { AddPrintingOutcome, BuilderEntryInput, DeckReadiness, PrintingChangeOutcome } from "./types.js";

import { isBasicEnergyName } from "../decklist/basic-energy.js";
import { canonicalPrintingKey } from "../decklist/printing.js";

const SECTION_ORDER: readonly DecklistSection["type"][] = ["Pokémon", "Trainer", "Energy"];

export interface PrintingRow {
  readonly entryIndex: number;
  readonly sectionIndex: number;
}

interface MutableDecklist { sections: MutableSection[] }

interface MutableEntry {
  count: number;
  name: string;
  ref: { collectorNumber: string; setCode: string };
}

interface MutableSection {
  entries: MutableEntry[];
  type: DecklistSection["type"];
}

/** Add one copy of a printing, checking the copy cap before any increment. */
export function addPrinting(
  decklist: Decklist,
  input: BuilderEntryInput,
): { readonly decklist: Decklist; readonly outcome: AddPrintingOutcome } {
  if (!input.addable || input.ref === null || input.sectionType === null) {
    return { decklist, outcome: "unaddable" };
  }
  const limit = copyLimitForName(input.name);
  if (limit !== null && copyCountForName(decklist, input.name) >= limit) {
    return { decklist, outcome: "copy-limit" };
  }

  const key = canonicalPrintingKey(input.ref);
  const next = clone(decklist);
  for (const section of next.sections) {
    const entry = section.entries.find((candidate) => canonicalPrintingKey(candidate.ref) === key);
    if (entry !== undefined) {
      entry.count += 1;
      return { decklist: next, outcome: "incremented" };
    }
  }

  const entry: DecklistEntry = { count: 1, name: input.name, ref: { ...input.ref } };
  const existing = next.sections.find((section) => section.type === input.sectionType);
  if (existing !== undefined) {
    existing.entries.push(entry);
  } else {
    next.sections.push({ entries: [entry], type: input.sectionType });
    next.sections.sort(
      (a, b) => SECTION_ORDER.indexOf(a.type) - SECTION_ORDER.indexOf(b.type),
    );
  }
  return { decklist: next, outcome: "added" };
}

/** Total copies of a card name across all printings and casing variants. */
export function copyCountForName(decklist: Decklist, name: string): number {
  const key = cardNameKey(name);
  let total = 0;
  for (const section of decklist.sections) {
    for (const entry of section.entries) {
      if (cardNameKey(entry.name) === key) total += entry.count;
    }
  }
  return total;
}

/** Copy limit for a card name; basic Energy is exempt. */
export function copyLimitForName(name: string): null | number {
  return isBasicEnergyName(name) ? null : 4;
}


/** Advisory readiness summary; full legality stays with Deck Check. */
export function deckReadiness(decklist: Decklist): DeckReadiness {
  const sectionCounts: Record<DecklistSection["type"], number> = { Energy: 0, Pokémon: 0, Trainer: 0 };
  const countsByName = new Map<string, { count: number; name: string }>();
  for (const section of decklist.sections) {
    for (const entry of section.entries) {
      sectionCounts[section.type] += entry.count;
      const key = cardNameKey(entry.name);
      const current = countsByName.get(key);
      if (current === undefined) countsByName.set(key, { count: entry.count, name: entry.name });
      else current.count += entry.count;
    }
  }
  const total = sectionCounts.Energy + sectionCounts.Pokémon + sectionCounts.Trainer;
  const copyViolations = [...countsByName.values()]
    .filter(({ count, name }) => {
      const limit = copyLimitForName(name);
      return limit !== null && count > limit;
    })
    .map(({ count, name }) => ({ count, limit: 4, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return {
    copyViolations,
    isReady: total === 60 && copyViolations.length === 0,
    legality: {
      href: "/toolbelt/deck-check",
      message: "Deck Check verifies full card legality and Basic Pokémon rules.",
      status: "deferred-to-deck-check",
    },
    sectionCounts,
    total,
  };
}

/** Decrement one printing by canonical key, removing the entry (and empty section) at zero. */
export function decrementPrinting(decklist: Decklist, key: string): Decklist {
  const canonicalKey = canonicalPrintingKey(parseKey(key));
  const next = clone(decklist);
  for (const section of next.sections) {
    const index = section.entries.findIndex(
      (candidate) => canonicalPrintingKey(candidate.ref) === canonicalKey,
    );
    if (index >= 0) {
      const entry = section.entries[index];
      if (entry === undefined) return decklist;
      if (entry.count <= 1) section.entries.splice(index, 1);
      else entry.count -= 1;
      return pruneEmptySections(next);
    }
  }
  return decklist;
}

/** Decrement one exact stored row, pruning the section when it empties. */
export function decrementPrintingAt(decklist: Decklist, row: PrintingRow): Decklist {
  const next = clone(decklist);
  const section = next.sections[row.sectionIndex];
  const entry = section?.entries[row.entryIndex];
  if (section === undefined || entry === undefined) return decklist;
  if (entry.count <= 1) section.entries.splice(row.entryIndex, 1);
  else entry.count -= 1;
  return pruneEmptySections(next);
}

/** Increment one printing by canonical key, respecting the name copy cap. */
export function incrementPrinting(
  decklist: Decklist,
  key: string,
): { readonly decklist: Decklist; readonly outcome: PrintingChangeOutcome } {
  const canonicalKey = canonicalPrintingKey(parseKey(key));
  const next = clone(decklist);
  for (const section of next.sections) {
    const entry = section.entries.find((candidate) => canonicalPrintingKey(candidate.ref) === canonicalKey);
    if (entry !== undefined) {
      const limit = copyLimitForName(entry.name);
      if (limit !== null && copyCountForName(next, entry.name) >= limit) {
        return { decklist, outcome: "copy-limit" };
      }
      entry.count += 1;
      return { decklist: next, outcome: "incremented" };
    }
  }
  return { decklist, outcome: "not-found" };
}

/** Increment one exact stored row, respecting the card-name copy cap. */
export function incrementPrintingAt(
  decklist: Decklist,
  row: PrintingRow,
): { readonly decklist: Decklist; readonly outcome: PrintingChangeOutcome } {
  const next = clone(decklist);
  const entry = next.sections[row.sectionIndex]?.entries[row.entryIndex];
  if (entry === undefined) return { decklist, outcome: "not-found" };
  const limit = copyLimitForName(entry.name);
  if (limit !== null && copyCountForName(next, entry.name) >= limit) {
    return { decklist, outcome: "copy-limit" };
  }
  entry.count += 1;
  return { decklist: next, outcome: "incremented" };
}

/** Remove every copy of one printing by canonical key. */
export function removePrinting(decklist: Decklist, key: string): Decklist {
  const canonicalKey = canonicalPrintingKey(parseKey(key));
  const next = clone(decklist);
  for (const section of next.sections) {
    section.entries = section.entries.filter(
      (entry) => canonicalPrintingKey(entry.ref) !== canonicalKey,
    );
  }
  return pruneEmptySections(next);
}

/** Remove one exact stored row (all its copies), pruning empty sections. */
export function removePrintingAt(decklist: Decklist, row: PrintingRow): Decklist {
  const next = clone(decklist);
  const section = next.sections[row.sectionIndex];
  if (section?.entries[row.entryIndex] === undefined) return decklist;
  section.entries.splice(row.entryIndex, 1);
  return pruneEmptySections(next);
}

/** Map a registry category to its decklist section, or null when unknown. */
export function sectionForCategory(category: null | string): DecklistSection["type"] | null {
  switch (category?.trim().toLowerCase()) {
    case "energy":
      return "Energy";
    case "pokemon":
    case "pokémon":
      return "Pokémon";
    case "trainer":
      return "Trainer";
    default:
      return null;
  }
}

function cardNameKey(name: string): string {
  return name.trim().toLowerCase();
}

function clone(decklist: Decklist): MutableDecklist {
  return {
    sections: decklist.sections.map((section) => ({
      entries: section.entries.map(
        (entry): MutableEntry => ({ count: entry.count, name: entry.name, ref: { ...entry.ref } }),
      ),
      type: section.type,
    })),
  };
}

function parseKey(key: string): { collectorNumber: string; setCode: string } {
  const separator = key.lastIndexOf(":");
  if (separator < 0) return { collectorNumber: key, setCode: "" };
  return { collectorNumber: key.slice(separator + 1), setCode: key.slice(0, separator) };
}

function pruneEmptySections(decklist: MutableDecklist): Decklist {
  return toDecklist({
    sections: decklist.sections.filter((section) => section.entries.length > 0),
  });
}

function toDecklist(decklist: MutableDecklist): Decklist {
  return {
    sections: decklist.sections.map((section) => ({
      entries: section.entries.map((entry) => ({ ...entry, ref: { ...entry.ref } })),
      type: section.type,
    })),
  };
}
