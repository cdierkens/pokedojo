import type {
  BuilderCardInput,
  CardBuilderQuery,
  CardBuilderSearchResponse,
  CardFunctionResult,
  PreparedBuilderCard,
  RulesetNotPopulatedError,
} from "@pokedojo/logic";
import type { CardFunctionEntry } from "@pokedojo/types";

import {
  comparePrintingResults,
  didYouMeanNames,
  entryMatchesSelector,
  isPreparedExactLiteralMatch,
  matchesFacets,
  matchesPreparedLiteralCardQuery,
  nearPreparedLiteralMatchDistance,
  POPULATED_RULESETS,
  prepareBuilderCard,
  prepareLiteralQuery,
  RulesetNotPopulatedError as RulesetNotPopulatedErrorClass,
  setReleaseDateForSetId,
} from "@pokedojo/logic";
import { Context, Data, Effect, Layer } from "effect";

import type { CardFunctionQueries } from "./card-functions.js";
import type { CardSearchResult } from "./card-search.js";
import type { StandardCardPoolService } from "./standard-card-pool.js";

import { toCardFace } from "./card-face.js";
import { CardFunctionQueriesLayer } from "./card-functions-firestore.js";
import { CardFunctionQueries as CardFunctionQueriesTag } from "./card-functions.js";
import { toPrintingInfo } from "./printing-info.js";
import { STANDARD_POOL_TTL_MS, StandardCardPool, StandardCardPoolLive } from "./standard-card-pool.js";

export interface CardBuilderSearch {
  readonly search: (
    query: CardBuilderQuery,
  ) => Effect.Effect<CardBuilderSearchResponse, CardBuilderSearchError | RulesetNotPopulatedError>;
}

export class CardBuilderSearchError extends Data.TaggedError("CardBuilderSearchError")<{
  readonly cause?: unknown;
  readonly message: string;
}> {}

export const CardBuilderSearch = Context.GenericTag<CardBuilderSearch>("@pokedojo/CardBuilderSearch");

export interface CardBuilderSearchDeps {
  readonly functions: CardFunctionQueries;
  readonly now?: () => number;
  readonly pool: StandardCardPoolService;
}

interface BuilderCandidate {
  readonly card: CardSearchResult;
  readonly input: BuilderCardInput;
  readonly prepared: PreparedBuilderCard;
}

interface NearCandidate extends BuilderCandidate {
  readonly distance: number;
}

interface StrictCandidate extends BuilderCandidate {
  readonly exact: boolean;
}

interface TimedEntries {
  readonly loadedAt: number;
  readonly value: ReadonlyMap<string, readonly CardFunctionEntry[]>;
}

/**
 * Builder search: Cards-only literal matching over the shared Standard pool,
 * with a bounded near-match fallback and no LLM dependency.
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

        const poolData = yield* deps.pool.get({ includeBasicEnergy: true, ruleset: "standard" });
        const entriesByCard = yield* getEntries();
        const text = query.text?.trim() ?? "";
        const effective = query.facets ?? {};
        const limit = query.limit ?? 10;
        const offset = query.offset ?? 0;
        const preparedQuery = prepareLiteralQuery(text);

        const candidates: BuilderCandidate[] = [];
        for (const card of poolData.cards) {
          const input = toBuilderInput(card, entriesByCard.get(card.docId) ?? []);
          if (!matchesFacets(input, effective)) continue;
          candidates.push({ card, input, prepared: prepareBuilderCard(input) });
        }

        const strict: StrictCandidate[] = candidates
          .filter(({ prepared }) => matchesPreparedLiteralCardQuery(prepared, preparedQuery))
          .map((candidate) => ({
            ...candidate,
            exact: isPreparedExactLiteralMatch(candidate.prepared, preparedQuery),
          }));

        let ranked: readonly BuilderCandidate[];
        let matchKind: "literal" | "near";
        let didYouMean: readonly string[];

        if (strict.length > 0) {
          ranked = [...strict].sort((left, right) =>
            comparePrintingResults(left.input, right.input, {
              exactA: left.exact,
              exactB: right.exact,
            }),
          );
          matchKind = "literal";
          didYouMean = [];
        } else {
          const near: NearCandidate[] = [];
          for (const candidate of candidates) {
            const distance = nearPreparedLiteralMatchDistance(candidate.prepared, preparedQuery);
            if (distance !== null) near.push({ ...candidate, distance });
          }
          near.sort(
            (left, right) =>
              left.distance - right.distance ||
              comparePrintingResults(left.input, right.input, { exactA: false, exactB: false }),
          );
          ranked = near;
          matchKind = near.length > 0 ? "near" : "literal";
          didYouMean =
            matchKind === "near"
              ? didYouMeanNames(ranked.map(({ card }) => ({ name: card.name })), 3)
              : [];
        }

        const totalMatching = ranked.length;
        const results: CardFunctionResult[] = ranked
          .slice(offset, offset + limit)
          .map(({ card, input }) => {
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
          didYouMean,
          matchKind,
          results,
          textFacets: {},
          totalMatching,
        } satisfies CardBuilderSearchResponse;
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

let cachedBuilderSearch: CardBuilderSearch | null = null;

const makeCachedBuilderSearch = Effect.gen(function* () {
  if (cachedBuilderSearch !== null) return cachedBuilderSearch;
  const [pool, functions] = yield* Effect.all([StandardCardPool, CardFunctionQueriesTag]);
  cachedBuilderSearch = makeCardBuilderSearch({ functions, pool });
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
  Layer.provide(CardFunctionQueriesLayer),
);
