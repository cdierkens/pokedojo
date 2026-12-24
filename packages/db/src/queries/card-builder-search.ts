import type {
  BuilderCardInput,
  CardBuilderQuery,
  CardFunctionResult,
  CardFunctionSearchResponse,
  CardPrintingInfo,
  RulesetNotPopulatedError,
} from "@pokedojo/logic";
import type { CardFunctionEntry } from "@pokedojo/types";

import {
  comparePrintingResults,
  derivePrintingIdentity,
  entryMatchesSelector,
  isExactLiteralMatch,
  matchesFacets,
  matchesLiteralCardQuery,
  POPULATED_RULESETS,
  RulesetNotPopulatedError as RulesetNotPopulatedErrorClass,
  sectionForCategory,
  setReleaseDateForSetId,
} from "@pokedojo/logic";
import { Context, Data, Effect, Layer } from "effect";

import type { CardFunctionSearch } from "./card-function-search.js";
import type { CardFunctionQueries } from "./card-functions.js";
import type { CardSearchResult } from "./card-search.js";
import type { StandardCardPoolService } from "./standard-card-pool.js";

import { CardFunctionSearchLive } from "./card-function-search-live.js";
import { CardFunctionQueriesLayer } from "./card-functions-firestore.js";
import { CardFunctionQueries as CardFunctionQueriesTag } from "./card-functions.js";
import { CardFunctionSearch as CardFunctionSearchTag } from "./card-function-search.js";
import { STANDARD_POOL_TTL_MS, StandardCardPool, StandardCardPoolLive } from "./standard-card-pool.js";
import { toCardFace } from "./card-function-search-live.js";

export class CardBuilderSearchError extends Data.TaggedError("CardBuilderSearchError")<{
  readonly cause?: unknown;
  readonly message: string;
}> {}

export interface CardBuilderSearch {
  readonly search: (
    query: CardBuilderQuery,
  ) => Effect.Effect<CardFunctionSearchResponse, CardBuilderSearchError | RulesetNotPopulatedError>;
}

export const CardBuilderSearch = Context.GenericTag<CardBuilderSearch>("@pokedojo/CardBuilderSearch");

export interface CardBuilderSearchDeps {
  readonly functionSearch: CardFunctionSearch;
  readonly functions: CardFunctionQueries;
  readonly now?: () => number;
  readonly pool: StandardCardPoolService;
}

interface TimedEntries {
  readonly loadedAt: number;
  readonly value: ReadonlyMap<string, readonly CardFunctionEntry[]>;
}

function toPrintingInfo(card: CardSearchResult): CardPrintingInfo {
  const identity = derivePrintingIdentity({
    liveCode: card.liveCode,
    localId: card.localId,
    name: card.name,
    sectionType: sectionForCategory(card.category) ?? "Pokémon",
  });
  return {
    addable: identity.addable,
    collectorNumber: identity.ref?.collectorNumber ?? null,
    liveCode: identity.ref?.setCode ?? null,
    ref: identity.ref,
    setReleaseDate: setReleaseDateForSetId(card.setId),
    ...(identity.reason === undefined ? {} : { unaddableReason: identity.reason }),
  };
}

function toBuilderInput(
  card: CardSearchResult,
  entries: readonly CardFunctionEntry[],
): BuilderCardInput {
  return {
    abilities: card.abilities,
    attacks: card.attacks,
    category: card.category,
    docId: card.docId,
    energyType: card.energyType,
    entries,
    hp: card.hp,
    liveCode: card.liveCode,
    localId: card.localId,
    name: card.name,
    rarity: card.rarity,
    regulationMark: card.regulationMark,
    resistances: card.resistances,
    retreat: card.retreat,
    searchTokens: card.searchTokens,
    setId: card.setId,
    setName: card.setName,
    setReleaseDate: setReleaseDateForSetId(card.setId),
    stage: card.stage,
    suffix: card.suffix,
    trainerType: card.trainerType,
    types: card.types,
    weaknesses: card.weaknesses,
  };
}

/**
 * Builder search: literal Cards mode over the shared Standard pool (no LLM),
 * or Function mode delegating to CardFunctionSearch in prints mode.
 */
export function makeCardBuilderSearch(deps: CardBuilderSearchDeps): CardBuilderSearch {
  const now = deps.now ?? (() => Date.now());
  let entriesCache: null | TimedEntries = null;

  const getEntries = (): Effect.Effect<
    ReadonlyMap<string, readonly CardFunctionEntry[]>,
    CardBuilderSearchError
  > =>
    Effect.gen(function* () {
      if (entriesCache !== null && now() - entriesCache.loadedAt < STANDARD_POOL_TTL_MS) {
        return entriesCache.value;
      }
      const value = yield* deps.functions.listAll().pipe(
        Effect.mapError(
          (cause) => new CardBuilderSearchError({ cause, message: "cardBuilderSearch entries failed" }),
        ),
      );
      entriesCache = { loadedAt: now(), value };
      return value;
    });

  return {
    search: (query) =>
      Effect.gen(function* () {
        if (!POPULATED_RULESETS.has(query.ruleset)) {
          return yield* Effect.fail(new RulesetNotPopulatedErrorClass({ ruleset: query.ruleset }));
        }

        if (query.mode === "function") {
          return yield* deps.functionSearch.search({
            ...query,
            includeBasicEnergy: true,
            ruleset: "standard",
            unique: "prints",
          });
        }

        const poolData = yield* deps.pool.get({ includeBasicEnergy: true, ruleset: "standard" });
        const entriesByCard = yield* getEntries();
        const text = query.text?.trim() ?? "";
        const effective = query.facets ?? {};
        const limit = query.limit ?? 50;

        const pairs = poolData.cards
          .map((card) => ({ card, input: toBuilderInput(card, entriesByCard.get(card.docId) ?? []) }))
          .filter(({ input }) => matchesLiteralCardQuery(input, text) && matchesFacets(input, effective));

        const sorted = [...pairs].sort((a, b) =>
          comparePrintingResults(a.input, b.input, {
            exactA: isExactLiteralMatch(a.input, text),
            exactB: isExactLiteralMatch(b.input, text),
          }),
        );

        const results: CardFunctionResult[] = sorted.map(({ card, input }) => {
          const matchedEntries =
            effective.functions !== undefined && effective.functions.size > 0
              ? input.entries.filter((entry) =>
                  [...(effective.functions ?? [])].some((selector) => entryMatchesSelector(entry, selector)),
                )
              : input.entries;
          return {
            card: toCardFace(card),
            cardId: card.docId,
            category: card.category,
            matchedArchetypes: [],
            matchedEntries,
            name: card.name,
            playRate: 0,
            printing: toPrintingInfo(card),
            regulationMark: card.regulationMark,
            score: 0,
            setName: card.setName,
            stage: card.stage,
            types: card.types,
          };
        });

        return {
          results: results.slice(0, limit),
          textFacets: {},
          totalMatching: results.length,
        } satisfies CardFunctionSearchResponse;
      }).pipe(
        Effect.catchIf(
          (e): e is Exclude<typeof e, RulesetNotPopulatedError> => e._tag !== "RulesetNotPopulatedError",
          (cause) =>
            Effect.fail(
              cause instanceof CardBuilderSearchError
                ? cause
                : new CardBuilderSearchError({
                    cause,
                    message: cause instanceof Error ? cause.message : String(cause),
                  }),
            ),
        ),
      ),
  };
}

let cachedBuilderSearch: CardBuilderSearch | null = null;

const makeCachedBuilderSearch = Effect.gen(function* () {
  if (cachedBuilderSearch !== null) return cachedBuilderSearch;
  const [pool, functions, functionSearch] = yield* Effect.all([
    StandardCardPool,
    CardFunctionQueriesTag,
    CardFunctionSearchTag,
  ]);
  cachedBuilderSearch = makeCardBuilderSearch({ functionSearch, functions, pool });
  return cachedBuilderSearch;
});

/** Clear the module singleton; tests call this before (and optionally after) singleton assertions. */
export function resetCardBuilderSearchCacheForTests(): void {
  cachedBuilderSearch = null;
}

/** Internal seam: the singleton builder search over caller-provided layers. */
export const CardBuilderSearchLayer = Layer.effect(CardBuilderSearch, makeCachedBuilderSearch);

export const CardBuilderSearchLive = CardBuilderSearchLayer.pipe(
  Layer.provide(StandardCardPoolLive),
  Layer.provide(CardFunctionSearchLive),
  Layer.provide(CardFunctionQueriesLayer),
);
