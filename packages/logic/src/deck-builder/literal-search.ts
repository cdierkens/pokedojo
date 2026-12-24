import type { CardFunctionEntry } from "@pokedojo/types";

import { canonicalCollectorNumber } from "../decklist/printing.js";
import { SET_BY_TCGDEX_ID } from "../set-catalog/lookup.js";

/** Card fields the builder's literal search and printing sort read. */
export interface BuilderCardInput {
  readonly abilities: null | readonly { readonly name?: string }[];
  readonly attacks: null | readonly { readonly cost?: readonly string[] }[];
  readonly category: null | string;
  readonly docId: string;
  readonly energyType: null | string;
  readonly entries: readonly CardFunctionEntry[];
  readonly hp: null | number;
  readonly liveCode: null | string;
  readonly localId: null | string;
  readonly name: string;
  readonly rarity: null | string;
  readonly regulationMark: null | string;
  readonly resistances: null | readonly { readonly type?: string }[];
  readonly retreat: null | number;
  readonly searchTokens: readonly string[];
  readonly setId: null | string;
  readonly setName: string;
  readonly setReleaseDate: null | string;
  readonly stage: null | string;
  readonly suffix: null | string;
  readonly trainerType: null | string;
  readonly types: null | readonly string[];
  readonly weaknesses: null | readonly { readonly type?: string }[];
}

export interface PrintingComparatorInput {
  readonly docId: string;
  readonly liveCode: null | string;
  readonly localId: null | string;
  readonly name: string;
  readonly regulationMark: null | string;
  readonly setName: string;
  readonly setReleaseDate: null | string;
}

/** Deterministic printing order: exact first, newest set first, then stable fallbacks. */
export function comparePrintingResults(
  a: PrintingComparatorInput,
  b: PrintingComparatorInput,
  opts: { readonly exactA: boolean; readonly exactB: boolean },
): number {
  if (opts.exactA !== opts.exactB) return opts.exactA ? -1 : 1;
  const byDate = compareReleaseDates(a.setReleaseDate, b.setReleaseDate);
  if (byDate !== 0) return byDate;
  const byMark = (b.regulationMark ?? "").localeCompare(a.regulationMark ?? "");
  if (byMark !== 0) return byMark;
  const bySet = a.setName.localeCompare(b.setName);
  if (bySet !== 0) return bySet;
  const byCollector = compareCollectors(a.localId, b.localId);
  if (byCollector !== 0) return byCollector;
  return a.docId.localeCompare(b.docId);
}

/** True when the query exactly names this card or its `${liveCode} ${number}` printing. */
export function isExactLiteralMatch(card: BuilderCardInput, text: string): boolean {
  const query = text.trim().toLowerCase();
  if (query === "") return false;
  if (query === card.name.toLowerCase()) return true;
  if (card.liveCode === null || card.localId === null) return false;
  const canonical = canonicalCollectorNumber(card.localId).toLowerCase();
  const raw = card.localId.toLowerCase();
  const live = card.liveCode.toLowerCase();
  return query === `${live} ${canonical}` || query === `${live} ${raw}` || query === canonical || query === raw;
}

/** Literal AND-token match across name, set code/name, collector number, and search tokens. */
export function matchesLiteralCardQuery(card: BuilderCardInput, text: string): boolean {
  const tokens = queryTokens(text);
  if (tokens.length === 0) return true;
  const name = card.name.toLowerCase();
  const setName = card.setName.toLowerCase();
  const liveCode = card.liveCode?.toLowerCase() ?? null;
  const canonical = card.localId === null ? null : canonicalCollectorNumber(card.localId).toLowerCase();
  const rawLocal = card.localId?.toLowerCase() ?? null;
  const searchTokens = new Set(card.searchTokens.map((token) => token.toLowerCase()));
  return tokens.every(
    (token) =>
      name.includes(token) ||
      setName.includes(token) ||
      token === liveCode ||
      token === canonical ||
      token === rawLocal ||
      searchTokens.has(token),
  );
}

/** Release date for a TCGdex set id from the committed set catalog. */
export function setReleaseDateForSetId(setId: null | string): null | string {
  if (setId === null) return null;
  return SET_BY_TCGDEX_ID.get(setId)?.releaseDate ?? null;
}

function compareCollectors(a: null | string, b: null | string): number {
  const left = a === null ? "" : canonicalCollectorNumber(a).toLowerCase();
  const right = b === null ? "" : canonicalCollectorNumber(b).toLowerCase();
  const leftNumber = /^\d+$/.test(left) ? Number(left) : null;
  const rightNumber = /^\d+$/.test(right) ? Number(right) : null;
  if (leftNumber !== null && rightNumber !== null && leftNumber !== rightNumber) {
    return leftNumber - rightNumber;
  }
  return left.localeCompare(right);
}

function compareReleaseDates(a: null | string, b: null | string): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return b.localeCompare(a);
}

function queryTokens(text: string): readonly string[] {
  return text.trim().toLowerCase().split(/\s+/).filter((token) => token !== "");
}
