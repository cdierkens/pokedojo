/**
 * CardSearch — Effect service for full-text card search using Firestore
 * `searchTokens` array-contains queries.
 *
 * Tokens are pre-computed during card normalization (card-normalizer pipeline).
 * Single-token queries use a direct Firestore index. Multi-token queries use
 * the rarest token for the indexed query and filter remaining tokens client-side.
 */
import type { AmbiguousLiveCodeError, CardReference } from "@pokedojo/logic";

import { Context, Effect } from "effect";

import type { FirestoreInfraError } from "./errors.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface CardAbilitySummary {
  readonly effect?: string;
  readonly name?: string;
  readonly type?: string;
}

export interface CardAttackSummary {
  readonly cost?: string[];
  readonly damage?: string;
  readonly effect?: string;
  readonly name?: string;
}

export interface CardResistanceSummary {
  readonly type?: string;
  readonly value?: string;
}

export interface CardSearch {
  /**
   * Look up a single card by its Firestore document ID (`<tcgdexSetId>-<localId>`,
   * e.g. "sv08-076"). Returns null when no card matches.
   *
   * This is the unambiguous, ID-based lookup — prefer it over name-based search
   * when analyzing decklists, since decklists carry set+number per card.
   */
  readonly getByDocId: (
    docId: string,
  ) => Effect.Effect<CardSearchResult | null, CardSearchQueryError>;

  /**
   * Look up a single card by its structured reference (set code + collector
   * number). Resolves the set's padding width to build the doc ID. Returns
   * null when no card matches.
   */
  readonly getByRef: (
    ref: CardReference,
  ) => Effect.Effect<CardSearchResult | null, CardSearchQueryError>;

  /**
   * Batch lookup of cards by reference. Resolves each set's padding width and
   * reads docs in parallel, skipping refs whose card does not exist. Used for
   * bulk prefetch (e.g. decklist pages).
   */
  readonly getByRefs: (
    refs: readonly CardReference[],
  ) => Effect.Effect<CardSearchResult[], CardSearchQueryError>;

  /**
   * Enumerate Standard-legal (H-on) cards, optionally narrowed to a regulation
   * mark range pushed into the Firestore query. Used as the candidate pool for
   * attribute-only facet searches that have no function or free-text term.
   */
  readonly listStandard: (
    opts?: { readonly regMarkMax?: string; readonly regMarkMin?: string },
  ) => Effect.Effect<CardSearchResult[], CardSearchQueryError>;

  /** Enumerate basic Energy printings (stored `energyType: "Normal"`), which may have null regulation marks. */
  readonly listBasicEnergy: () => Effect.Effect<CardSearchResult[], CardSearchQueryError>;

  /** Search cards by a single keyword token (indexed, fast) */
  readonly searchByToken: (
    token: string,
    opts?: CardSearchOptions,
  ) => Effect.Effect<CardSearchResult[], CardSearchQueryError>;

  /** Search cards by multiple tokens (intersected client-side) */
  readonly searchByTokens: (
    tokens: string[],
    opts?: CardSearchOptions,
  ) => Effect.Effect<CardSearchResult[], CardSearchQueryError>;
}

export interface CardSearchOptions {
  readonly limit?: number;
  readonly regMarkMin?: string;
}

export type CardSearchQueryError = AmbiguousLiveCodeError | FirestoreInfraError;

export interface CardSearchResult {
  readonly abilities: CardAbilitySummary[] | null;
  readonly attacks: CardAttackSummary[] | null;
  readonly category: null | string;
  readonly dexId: null | number[];
  readonly docId: string;
  readonly effect: null | string;
  readonly energyType: null | string;
  readonly evolveFrom: null | string;
  readonly hp: null | number;
  readonly image: null | string;
  readonly liveCode: null | string;
  readonly localId: null | string;
  readonly name: string;
  readonly rarity: null | string;
  readonly regulationMark: null | string;
  readonly resistances: CardResistanceSummary[] | null;
  readonly retreat: null | number;
  readonly searchTokens: readonly string[];
  readonly setId: null | string;
  readonly setName: string;
  readonly stage: null | string;
  readonly subtypes: null | string[];
  readonly suffix: null | string;
  readonly trainerType: null | string;
  readonly types: null | string[];
  readonly weaknesses: CardWeaknessSummary[] | null;
}

export interface CardWeaknessSummary {
  readonly type?: string;
  readonly value?: string;
}

// ---------------------------------------------------------------------------
// Tag
// ---------------------------------------------------------------------------

export const CardSearch = Context.GenericTag<CardSearch>("@pokedojo/CardSearch");
