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

export interface NormalizedBuilderCardFields {
  readonly canonical: null | string;
  readonly liveCode: null | string;
  readonly name: string;
  readonly nameTokens: readonly string[];
  readonly rawLocal: null | string;
  readonly searchTokens: ReadonlySet<string>;
  readonly setName: string;
}

export interface PreparedBuilderCard extends NormalizedBuilderCardFields {
  readonly card: BuilderCardInput;
}

export interface PreparedLiteralQuery {
  readonly normalizedText: string;
  readonly tokens: readonly string[];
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
  return isPreparedExactLiteralMatch(prepareBuilderCard(card), prepareLiteralQuery(text));
}

/** Prepared exact-match check; empty normalized text never matches. */
export function isPreparedExactLiteralMatch(card: PreparedBuilderCard, query: PreparedLiteralQuery): boolean {
  if (query.normalizedText === "") return false;
  if (query.normalizedText === card.name) return true;
  if (card.liveCode === null || card.canonical === null || card.rawLocal === null) return false;
  return (
    query.normalizedText === `${card.liveCode} ${card.canonical}` ||
    query.normalizedText === `${card.liveCode} ${card.rawLocal}` ||
    query.normalizedText === card.canonical ||
    query.normalizedText === card.rawLocal
  );
}

/** Literal AND-token match across normalized name, set code/name, collector number, and search tokens. */
export function matchesLiteralCardQuery(card: BuilderCardInput, text: string): boolean {
  return matchesPreparedLiteralCardQuery(prepareBuilderCard(card), prepareLiteralQuery(text));
}

/** Prepared strict literal match; no tokens matches all cards. */
export function matchesPreparedLiteralCardQuery(card: PreparedBuilderCard, query: PreparedLiteralQuery): boolean {
  if (query.tokens.length === 0) return true;
  return query.tokens.every((token) => strictTokenMatches(card, token));
}

/** Bounded typo distance over card names; strict token matches cost zero. */
export function nearLiteralMatchDistance(card: BuilderCardInput, text: string): null | number {
  return nearPreparedLiteralMatchDistance(prepareBuilderCard(card), prepareLiteralQuery(text));
}

/** Prepared near-match distance; reuses normalized card fields and query tokens. */
export function nearPreparedLiteralMatchDistance(card: PreparedBuilderCard, query: PreparedLiteralQuery): null | number {
  if (query.tokens.length === 0) return null;
  let total = 0;
  for (const token of query.tokens) {
    if (strictTokenMatches(card, token)) continue;
    if (token.length < 4) return null;
    const threshold = token.length <= 5 ? 1 : 2;
    let best: null | number = null;
    for (const nameToken of card.nameTokens) {
      const distance = boundedLevenshteinDistance(token, nameToken, threshold);
      if (distance !== null && (best === null || distance < best)) best = distance;
    }
    if (best === null) return null;
    total += best;
  }
  return total;
}

/** Prepare a card's normalized fields once for strict, near, and exact matching. */
export function prepareBuilderCard(card: BuilderCardInput): PreparedBuilderCard {
  const name = normalizeCardSearchText(card.name);
  return {
    canonical: card.localId === null ? null : normalizeCardSearchText(canonicalCollectorNumber(card.localId)),
    card,
    liveCode: card.liveCode === null ? null : normalizeCardSearchText(card.liveCode),
    name,
    nameTokens: name.split(" ").filter((token) => token !== ""),
    rawLocal: card.localId === null ? null : normalizeCardSearchText(card.localId),
    searchTokens: new Set(card.searchTokens.map(normalizeCardSearchText)),
    setName: normalizeCardSearchText(card.setName),
  };
}

/** Prepare query text/tokens once for repeated candidate matching. */
export function prepareLiteralQuery(text: string): PreparedLiteralQuery {
  return {
    normalizedText: normalizeCardSearchText(text),
    tokens: normalizeCardQueryTokens(text),
  };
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

function strictTokenMatches(card: NormalizedBuilderCardFields, token: string): boolean {
  return (
    card.name.includes(token) ||
    card.setName.includes(token) ||
    token === card.liveCode ||
    token === card.canonical ||
    token === card.rawLocal ||
    card.searchTokens.has(token)
  );
}
