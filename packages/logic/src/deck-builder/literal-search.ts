import type { CardFunctionEntry } from "@pokedojo/types";

import { canonicalCollectorNumber } from "../decklist/printing.js";
import { SET_BY_TCGDEX_ID } from "../set-catalog/lookup.js";
import { normalizeCardQueryTokens, normalizeCardSearchText } from "./normalize.js";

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

interface NormalizedCardFields {
  readonly canonical: null | string;
  readonly liveCode: null | string;
  readonly name: string;
  readonly rawLocal: null | string;
  readonly searchTokens: ReadonlySet<string>;
  readonly setName: string;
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

/** Unique card names in ranked-result order, capped for did-you-mean suggestions. */
export function didYouMeanNames(
  results: readonly { readonly name: string }[],
  limit = 3,
): readonly string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  for (const result of results) {
    if (seen.has(result.name)) continue;
    seen.add(result.name);
    names.push(result.name);
    if (names.length >= limit) break;
  }
  return names;
}

/** True when the query exactly names this card or its `${liveCode} ${number}` printing. */
export function isExactLiteralMatch(card: BuilderCardInput, text: string): boolean {
  if (text.trim() === "") return false;
  const query = normalizeCardSearchText(text);
  if (query === "") return false;
  if (query === normalizeCardSearchText(card.name)) return true;
  if (card.liveCode === null || card.localId === null) return false;
  const live = normalizeCardSearchText(card.liveCode);
  const canonical = normalizeCardSearchText(canonicalCollectorNumber(card.localId));
  const raw = normalizeCardSearchText(card.localId);
  return query === `${live} ${canonical}` || query === `${live} ${raw}` || query === canonical || query === raw;
}

/** Literal AND-token match across normalized name, set code/name, collector number, and search tokens. */
export function matchesLiteralCardQuery(card: BuilderCardInput, text: string): boolean {
  const tokens = normalizeCardQueryTokens(text);
  if (tokens.length === 0) return true;
  const fields = normalizedFields(card);
  return tokens.every((token) => strictTokenMatches(fields, token));
}

/** Bounded typo distance over card names; strict token matches cost zero. */
export function nearLiteralMatchDistance(card: BuilderCardInput, text: string): null | number {
  const tokens = normalizeCardQueryTokens(text);
  if (tokens.length === 0) return null;
  const fields = normalizedFields(card);
  const nameTokens = fields.name.split(" ").filter((token) => token !== "");
  let total = 0;
  for (const token of tokens) {
    if (strictTokenMatches(fields, token)) continue;
    if (token.length < 4) return null;
    const threshold = token.length <= 5 ? 1 : 2;
    let best: null | number = null;
    for (const nameToken of nameTokens) {
      const distance = boundedLevenshteinDistance(token, nameToken, threshold);
      if (distance !== null && (best === null || distance < best)) best = distance;
    }
    if (best === null) return null;
    total += best;
  }
  return total;
}

/** Release date for a TCGdex set id from the committed set catalog. */
export function setReleaseDateForSetId(setId: null | string): null | string {
  if (setId === null) return null;
  return SET_BY_TCGDEX_ID.get(setId)?.releaseDate ?? null;
}

function boundedLevenshteinDistance(left: string, right: string, maxDistance: number): null | number {
  const previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  let current = Array.from({ length: right.length + 1 }, () => 0);
  for (let leftIndex = 1; leftIndex <= left.length; leftIndex += 1) {
    current[0] = leftIndex;
    let rowMin = leftIndex;
    for (let rightIndex = 1; rightIndex <= right.length; rightIndex += 1) {
      const substitution = previous[rightIndex - 1] ?? 0;
      const insertion = current[rightIndex - 1] ?? 0;
      const deletion = previous[rightIndex] ?? 0;
      const cost = left[leftIndex - 1] === right[rightIndex - 1] ? 0 : 1;
      const value = Math.min(insertion + 1, deletion + 1, substitution + cost);
      current[rightIndex] = value;
      rowMin = Math.min(rowMin, value);
    }
    if (rowMin > maxDistance) return null;
    for (let index = 0; index <= right.length; index += 1) {
      previous[index] = current[index] ?? 0;
    }
    current = Array.from({ length: right.length + 1 }, () => 0);
  }
  const distance = previous[right.length] ?? maxDistance + 1;
  return distance <= maxDistance ? distance : null;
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

function normalizedFields(card: BuilderCardInput): NormalizedCardFields {
  return {
    canonical: card.localId === null ? null : normalizeCardSearchText(canonicalCollectorNumber(card.localId)),
    liveCode: card.liveCode === null ? null : normalizeCardSearchText(card.liveCode),
    name: normalizeCardSearchText(card.name),
    rawLocal: card.localId === null ? null : normalizeCardSearchText(card.localId),
    searchTokens: new Set(card.searchTokens.map(normalizeCardSearchText)),
    setName: normalizeCardSearchText(card.setName),
  };
}

function strictTokenMatches(fields: NormalizedCardFields, token: string): boolean {
  return (
    fields.name.includes(token) ||
    fields.setName.includes(token) ||
    token === fields.liveCode ||
    token === fields.canonical ||
    token === fields.rawLocal ||
    fields.searchTokens.has(token)
  );
}
