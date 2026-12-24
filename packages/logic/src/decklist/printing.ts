import type { CardReference, Decklist } from "@pokedojo/types";

import type { DecklistSectionType } from "./types.js";

import { parseDecklist } from "./parser.js";
import { serializeDecklist, toDecklist } from "./serialize.js";

export interface PrintingIdentity {
  readonly addable: boolean;
  readonly reason?: PrintingUnaddableReason;
  readonly ref: CardReference | null;
}

export type PrintingUnaddableReason =
  | "missing-collector-number"
  | "missing-live-code"
  | "unsupported-collector-number";

/** Canonical collector number: numeric ids lose leading zeros; others stay verbatim. */
export function canonicalCollectorNumber(localId: string): string {
  const trimmed = localId.trim();
  if (!/^\d+$/.test(trimmed)) return trimmed;
  const stripped = trimmed.replace(/^0+/, "");
  return stripped === "" ? "0" : stripped;
}

/** Canonical identity key for one physical printing, independent of zero padding. */
export function canonicalPrintingKey(ref: CardReference): string {
  return `${ref.setCode.trim().toUpperCase()}:${canonicalCollectorNumber(ref.collectorNumber)}`;
}

/** Return a shallow clone of a decklist, copying refs to avoid mutation. */
export function cloneDecklist(decklist: Decklist): Decklist {
  return {
    sections: decklist.sections.map((section) => ({
      entries: section.entries.map((entry) => ({ ...entry, ref: { ...entry.ref } })),
      type: section.type,
    })),
  };
}

/**
 * Derive a decklist-ready ref from a card doc identity, proving the entry
 * survives a serialize -> parse round trip through the current grammar.
 */
export function derivePrintingIdentity(input: {
  readonly liveCode: null | string;
  readonly localId: null | string;
  readonly name: string;
  readonly sectionType?: DecklistSectionType;
}): PrintingIdentity {
  const liveCode = input.liveCode?.trim() ?? "";
  if (liveCode === "") return { addable: false, reason: "missing-live-code", ref: null };
  const localId = input.localId?.trim() ?? "";
  if (localId === "") return { addable: false, reason: "missing-collector-number", ref: null };

  const ref: CardReference = { collectorNumber: canonicalCollectorNumber(localId), setCode: liveCode };
  const sectionType = input.sectionType ?? "Pokémon";
  const parsed = parseDecklist(
    serializeDecklist({
      sections: [{ entries: [{ count: 1, name: input.name, ref }], type: sectionType }],
    }),
  );
  const roundTripped = toDecklist(parsed);
  const entry = roundTripped.sections[0]?.entries[0];
  const ok =
    parsed.errors.length === 0 &&
    entry?.name === input.name &&
    entry.ref.setCode === ref.setCode &&
    entry.ref.collectorNumber === ref.collectorNumber;
  return ok
    ? { addable: true, ref }
    : { addable: false, reason: "unsupported-collector-number", ref };
}
