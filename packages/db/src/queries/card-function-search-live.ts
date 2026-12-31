/**
 * CardFunctionSearch — hybrid retrieval fusing dense, sparse, structured, and
 * usage modalities. Pure scoring lives in @pokedojo/logic; this file wires the
 * Effect services together.
 */
import type {
  CardFunctionResult,
  CardFunctionSearchResponse,
  CardSearchQuotaExceededError,
  CardSearchQuotaStoreError,
  CardSearchQuotaStoreService,
  FacetSpec,
  ParsedCardFunctionQuery,
} from "@pokedojo/logic";
import type { CardFunctionEntry } from "@pokedojo/types";

import {
  CardSearchQuotaStore as CardSearchQuotaStoreTag,
  comparePrintingResults,
  entryMatchesSelector,
  fuseScore,
  hasAnyFacet,
  keepLatestPerName,
  matchesFacets,
  POPULATED_RULESETS,
  resolveFacets,
  RulesetNotPopulatedError,
  setReleaseDateForSetId,
  sparseTokenScore,
  stripAbsorbedFacets,
  tokenize,
  weightsForTilt,
} from "@pokedojo/logic";
import { Effect, Layer } from "effect";

import type { EmbeddingIndex, ScoredCard } from "../embeddings/embedding-index.js";
import type { VertexAiService } from "../llm/vertex.js";
import type { ArchetypeProfileDoc, ArchetypeProfileQueries } from "./archetype-profiles.js";
import type { CardFunctionQueryParser } from "./card-function-parser.js";
import type { CardFunctionSearch } from "./card-function-search.js";
import type { CardFunctionQueries } from "./card-functions.js";
import type { CardSearch, CardSearchResult } from "./card-search.js";
import type { FirestoreInfraError } from "./errors.js";
import type { StandardCardPoolService } from "./standard-card-pool.js";

import { EmbeddingIndexLive, EmbeddingIndex as EmbeddingIndexTag } from "../embeddings/embedding-index.js";
import { FirestoreClientLive } from "../firestore-client.js";
import { VertexAiLive, VertexAiService as VertexAiTag } from "../llm/vertex.js";
import { ArchetypeProfileQueriesLayer } from "./archetype-profiles-firestore.js";
import { ArchetypeProfileQueries as ArchetypeProfilesTag } from "./archetype-profiles.js";
import { toCardFace } from "./card-face.js";
import { CardFunctionQueryParserLive } from "./card-function-parser-live.js";
import { CardFunctionQueryParser as ParserTag } from "./card-function-parser.js";
import { CardFunctionSearchError, CardFunctionSearch as CardFunctionSearchTag } from "./card-function-search.js";
import { CardFunctionQueriesLayer } from "./card-functions-firestore.js";
import { CardFunctionQueries as CardFunctionQueriesTag } from "./card-functions.js";
import { CardSearchLayer } from "./card-search-firestore.js";
import { CardSearchQuotaStoreLive } from "./card-search-quota-firestore.js";
import { CardSearch as CardSearchTag } from "./card-search.js";
import { toPrintingInfo } from "./printing-info.js";
import { StandardCardPool, StandardCardPoolLive } from "./standard-card-pool.js";

const DENSE_TOPK = 200;
const MAX_CANDIDATES = 500;
/** Pool + classification caches refresh on this cadence so the daily indexer's output lands without a restart. */
const POOL_TTL_MS = 60 * 60 * 1000;

export interface CardFunctionSearchDeps {
  readonly cards: CardSearch;
  readonly functions: CardFunctionQueries;
  readonly index: EmbeddingIndex;
  readonly parser: CardFunctionQueryParser;
  readonly pool: StandardCardPoolService;
  readonly profiles: ArchetypeProfileQueries;
  readonly quota: CardSearchQuotaStoreService;
  readonly vertex: VertexAiService;
}

interface Timed<T> {
  readonly loadedAt: number;
  readonly value: T;
}

const isFresh = <T>(entry: null | Timed<T> | undefined, now: number): entry is Timed<T> =>
  entry !== null && entry !== undefined && now - entry.loadedAt < POOL_TTL_MS;

interface ScoredCandidate {
  readonly card: CardSearchResult;
  readonly dense: number | undefined;
  readonly matchedArchetypes: CardFunctionResult["matchedArchetypes"];
  readonly matchedEntries: readonly CardFunctionEntry[];
  readonly matchedStrength: number;
  readonly name: string;
  readonly playRate: number;
  readonly regulationMark: null | string;
  readonly score: number;
  readonly setName: string;
  readonly sparse: number | undefined;
  readonly usage: number | undefined;
}

/**
 * Play rate per card name (0..1): how much each name is actually played across
 * the meta. Each archetype profile contributes its card inclusions weighted by
 * its list count, so big archetypes dominate. Returns an empty map when there
 * is no weighted-list volume to normalize against.
 */
export function computePlayRates(
  profiles: readonly ArchetypeProfileDoc[],
): Map<string, number> {
  const rates = new Map<string, number>();
  let totalWeight = 0;
  for (const p of profiles) totalWeight += p.totalWeightedLists;
  if (totalWeight <= 0) return rates;

  for (const p of profiles) {
    for (const c of p.coreCards) {
      rates.set(c.name, (rates.get(c.name) ?? 0) + c.weightedInclusion * p.totalWeightedLists);
    }
    for (const c of p.variableCards) {
      rates.set(c.name, (rates.get(c.name) ?? 0) + c.inclusion * p.totalWeightedLists);
    }
  }

  for (const [name, weight] of rates) rates.set(name, weight / totalWeight);
  return rates;
}

export function makeCardFunctionSearch(deps: CardFunctionSearchDeps): CardFunctionSearch {
  const { cards, functions, index, parser, pool, profiles, quota, vertex } = deps;

  // The classification map changes on set release / the daily indexer, so cache
  // it with a TTL. The legal pool is owned by the shared StandardCardPool.
  // Every facet filter then runs in memory; retrieval is the only per-query I/O.

  let entriesCache: null | Timed<ReadonlyMap<string, readonly CardFunctionEntry[]>> = null;
  const getEntries = (): Effect.Effect<ReadonlyMap<string, readonly CardFunctionEntry[]>, FirestoreInfraError> =>
    Effect.gen(function* () {
      if (isFresh(entriesCache, Date.now())) return entriesCache.value;
      const value = yield* functions.listAll();
      entriesCache = { loadedAt: Date.now(), value };
      return value;
    });

  // Play rate (how much each card name is actually played) changes slowly, so
  // cache it too. Derived from archetype-profile inclusion weighted by list count.
  let playRatesCache: Map<string, number> | null = null;
  const getPlayRates = (): Effect.Effect<Map<string, number>, never> =>
    Effect.gen(function* () {
      if (playRatesCache !== null) return playRatesCache;
      const attempt = yield* profiles.listAll().pipe(Effect.either);
      const all = attempt._tag === "Right" ? attempt.right : [];
      playRatesCache = computePlayRates(all);
      return playRatesCache;
    });

  // Bounded FIFO eviction for the query-level caches.
  const QUERY_CACHE_MAX = 1000;
  const cacheSet = <K, V>(cache: Map<K, V>, key: K, value: V): void => {
    if (cache.size >= QUERY_CACHE_MAX) {
      const oldest = cache.keys().next();
      if (!oldest.done) cache.delete(oldest.value);
    }
    cache.set(key, value);
  };

  // Query-level caches: parser.parse (Gemini generateJson) and vertex.embedText
  // are pure functions of their input text, so repeat queries reuse the cached
  // result instead of re-paying the round trip. Only successes are cached — a
  // transient Vertex failure retries on the next call.
  const parseCache = new Map<string, ParsedCardFunctionQuery>();
  const embedCache = new Map<string, readonly number[]>();

  return {
    search: (query, context) =>
      Effect.gen(function* () {
        let charged = false;
        const chargeOnce: Effect.Effect<
          void,
          CardSearchQuotaExceededError | CardSearchQuotaStoreError
        > = Effect.suspend(() => {
          if (charged) return Effect.void;
          charged = true;
          return quota.consume(context);
        });

        const cachedParse = (
          text: string,
        ): Effect.Effect<
          null | ParsedCardFunctionQuery,
          CardSearchQuotaExceededError | CardSearchQuotaStoreError
        > =>
          Effect.gen(function* () {
            const hit = parseCache.get(text);
            if (hit !== undefined) return hit;
            yield* chargeOnce;
            const attempt = yield* parser.parse(text).pipe(Effect.either);
            if (attempt._tag === "Left") return null;
            cacheSet(parseCache, text, attempt.right);
            return attempt.right;
          });

        const cachedEmbed = (
          text: string,
        ): Effect.Effect<
          null | readonly number[],
          CardSearchQuotaExceededError | CardSearchQuotaStoreError
        > =>
          Effect.gen(function* () {
            const hit = embedCache.get(text);
            if (hit !== undefined) return hit;
            yield* chargeOnce;
            const attempt = yield* vertex.embedText(text).pipe(Effect.either);
            if (attempt._tag === "Left") return null;
            cacheSet(embedCache, text, attempt.right);
            return attempt.right;
          });
        if (!POPULATED_RULESETS.has(query.ruleset)) {
          return yield* Effect.fail(new RulesetNotPopulatedError({ ruleset: query.ruleset }));
        }
        const limit = query.limit ?? 20;
        const text = query.text?.trim() ?? "";
        const materialized = query.facetsMaterialized === true;

        // Parse once: a materialized query already carries its text facets in
        // `query.textFacets`, so `text` only feeds dense/sparse retrieval.
        let parsed: null | ParsedCardFunctionQuery = null;
        if (text !== "" && !materialized) {
          parsed = yield* cachedParse(text);
        }
        // Where the query and a clicked filter name the same facet, the query
        // wins outright — never a union, which would widen a range the user
        // deliberately narrowed.
        const textFacets: FacetSpec = materialized ? (query.textFacets ?? {}) : (parsed?.facets ?? {});
        const effective = resolveFacets(query.facets ?? {}, textFacets);
        const selectors = [...(effective.functions ?? [])];
        const facetsActive = hasAnyFacet(effective);

        // The words the query spent to become hard filters must not also steer
        // dense/sparse retrieval, or dropping a filter would not widen results.
        const base = materialized ? (query.freeTextForVector ?? text) : (parsed?.freeTextForVector ?? text);
        const freeText = stripAbsorbedFacets(base, textFacets) || base || text;
        const effectiveTilt = materialized ? (query.tilt ?? "none") : (parsed?.tilt ?? "none");
        const weights = weightsForTilt(effectiveTilt);
        const tokens = tokenize(freeText);

        yield* Effect.logDebug(
          `cardSearch parsed: functions=[${selectors.map((f) => f.function).join(", ")}] tokens=${tokens.length} tilt=${effectiveTilt} facetsActive=${facetsActive}`,
        );

        // Phase 1 — retrieval and cached lookups in parallel.
        const [sparseCards, denseScored, poolData, entriesByCard, playRates, allProfiles] =
          yield* Effect.all(
            [
              tokens.length > 0
                ? cards.searchByTokens(tokens, { limit: DENSE_TOPK })
                : Effect.succeed<readonly CardSearchResult[]>([]),
              freeText !== ""
                ? Effect.gen(function* () {
                    const vec = yield* cachedEmbed(freeText);
                    if (vec === null) {
                      const empty: readonly ScoredCard[] = [];
                      return empty;
                    }
                    return yield* index.search(vec, DENSE_TOPK).pipe(
                      Effect.catchTag("EmbeddingIndexError", () => Effect.succeed<readonly ScoredCard[]>([])),
                    );
                  })
                : Effect.succeed<readonly ScoredCard[]>([]),
              pool.get({ includeBasicEnergy: query.includeBasicEnergy === true, ruleset: query.ruleset }),
              getEntries(),
              getPlayRates(),
              query.usageArchetype ? profiles.listAll() : Effect.succeed<readonly ArchetypeProfileDoc[]>([]),
            ],
            { concurrency: "unbounded" },
          );

        // Candidate selection (D8): with facets active, the whole legal pool is
        // the candidate set so a narrow filter can never under-fill `limit`.
        // Without facets, keep the bounded retrieve-then-score window.
        let candidates: readonly CardSearchResult[];
        if (facetsActive) {
          candidates = poolData.cards.filter((card) =>
            matchesFacets({ ...card, entries: entriesByCard.get(card.docId) ?? [] }, effective),
          );
        } else {
          const ids = new Set<string>();
          for (const c of sparseCards) ids.add(c.docId);
          for (const s of denseScored) ids.add(s.cardId);
          candidates = [...ids]
            .slice(0, MAX_CANDIDATES)
            .flatMap((id) => {
              const card = poolData.byId.get(id);
              return card === undefined ? [] : [card];
            });
        }

        yield* Effect.logDebug(
          `cardSearch modalities: dense=${denseScored.length > 0} sparse=${tokens.length > 0} structured=${selectors.length > 0} usage=${query.usageArchetype !== undefined} candidates=${candidates.length}`,
        );

        const denseMap = new Map(denseScored.map((s) => [s.cardId, s.score]));
        // Pool-first candidates weren't drawn from retrieval, so a card the
        // embedder didn't surface must score 0 on dense — leaving it undefined
        // would drop the modality from the mean and rank it above retrieved cards.
        const denseFor = (docId: string): number | undefined =>
          denseMap.get(docId) ?? (facetsActive && denseScored.length > 0 ? 0 : undefined);
        const scored: ScoredCandidate[] = [];

        for (const card of candidates) {
          const entries = entriesByCard.get(card.docId) ?? [];
          const matchedEntries = entries.filter((e) => selectors.some((f) => entryMatchesSelector(e, f)));
          const matchedFnCount = selectors.filter((f) => entries.some((e) => entryMatchesSelector(e, f))).length;
          const structured = selectors.length > 0 ? matchedFnCount / selectors.length : 1;
          const sparse = tokens.length > 0 ? sparseTokenScore(card.searchTokens, tokens) : undefined;
          const dense = denseFor(card.docId);
          const usage = usageBoost(card.name, allProfiles, query.usageArchetype);

          const score = freeText === "" ? 0 : fuseScore({ dense, sparse, structured, usage }, weights);
          const matchedStrength = matchedEntries.reduce((max, e) => Math.max(max, e.strength), 0);
          const playRate = playRates.get(card.name) ?? 0;

          scored.push({
            card,
            dense,
            matchedArchetypes: usage !== undefined ? [{ archetype: query.usageArchetype ?? "", inclusion: usage }] : [],
            matchedEntries,
            matchedStrength,
            name: card.name,
            playRate,
            regulationMark: card.regulationMark,
            score,
            setName: card.setName,
            sparse,
            usage,
          });
        }

        // Facet-only queries have no relevance signal: play rate, newest
        // printing, then name (§2.3.4). Text queries rank by fused score first.
        // Prints mode (builder only) keeps printing rows and uses release-date
        // tie-breakers after the relevance chain; names mode is unchanged.
        const printingMode = query.unique === "prints";
        scored.sort((a, b) => {
          const relevance =
            (b.score - a.score)
            || (b.playRate - a.playRate)
            || ((b.dense ?? -1) - (a.dense ?? -1))
            || ((b.sparse ?? -1) - (a.sparse ?? -1))
            || ((b.usage ?? -1) - (a.usage ?? -1))
            || (b.matchedStrength - a.matchedStrength);
          if (relevance !== 0) return relevance;
          return printingMode
            ? comparePrintingResults(
                {
                  docId: a.card.docId,
                  liveCode: a.card.liveCode,
                  localId: a.card.localId,
                  name: a.name,
                  regulationMark: a.regulationMark,
                  setName: a.setName,
                  setReleaseDate: setReleaseDateForSetId(a.card.setId),
                },
                {
                  docId: b.card.docId,
                  liveCode: b.card.liveCode,
                  localId: b.card.localId,
                  name: b.name,
                  regulationMark: b.regulationMark,
                  setName: b.setName,
                  setReleaseDate: setReleaseDateForSetId(b.card.setId),
                },
                { exactA: false, exactB: false },
              )
            : compareRegMark(b.regulationMark, a.regulationMark) ||
                a.name.localeCompare(b.name);
        });

        const ordered = printingMode ? scored : keepLatestPerName(scored);
        const results: CardFunctionResult[] = ordered.slice(0, limit).map((candidate) => ({
          card: toCardFace(candidate.card),
          cardId: candidate.card.docId,
          category: candidate.card.category,
          matchedArchetypes: candidate.matchedArchetypes,
          matchedEntries: candidate.matchedEntries,
          name: candidate.name,
          playRate: candidate.playRate,
          printing: toPrintingInfo(candidate.card),
          regulationMark: candidate.regulationMark,
          score: candidate.score,
          setName: candidate.setName,
          stage: candidate.card.stage,
          types: candidate.card.types,
        }));
        return {
          ...(parsed === null ? {} : { parsedFreeTextForVector: parsed.freeTextForVector, parsedTilt: parsed.tilt }),
          results,
          textFacets,
          totalMatching: ordered.length,
        } satisfies CardFunctionSearchResponse;
      }).pipe(
        Effect.catchIf(
          (
            e,
          ): e is Exclude<
            typeof e,
            CardSearchQuotaExceededError | CardSearchQuotaStoreError | RulesetNotPopulatedError
          > =>
            e._tag !== "RulesetNotPopulatedError" &&
            e._tag !== "CardSearchQuotaExceededError" &&
            e._tag !== "CardSearchQuotaStoreError",
          (cause) =>
            Effect.fail(new CardFunctionSearchError({
              cause,
              message: cause instanceof Error ? cause.message : String(cause),
            })),
        ),
      ),
  };
}

export { toCardFace } from "./card-face.js";

function compareRegMark(a: null | string, b: null | string): number {
  const x = a ?? "";
  const y = b ?? "";
  return x === y ? 0 : x > y ? 1 : -1;
}

function usageBoost(
  cardName: string,
  profiles: readonly ArchetypeProfileDoc[],
  usageArchetype?: string,
): number | undefined {
  if (!usageArchetype) return undefined;
  let best = 0;
  for (const p of profiles) {
    if (p.archetype !== usageArchetype) continue;
    for (const c of p.coreCards) if (c.name === cardName) best = Math.max(best, c.weightedInclusion);
    for (const c of p.variableCards) if (c.name === cardName) best = Math.max(best, c.inclusion);
  }
  return best > 0 ? best : undefined;
}

// Memoize the search service at module scope so its per-instance caches
// (parse/embed/legality/play-rate) survive across requests. Without this, a
// fresh `makeCardFunctionSearch` — and its empty caches — would be rebuilt on
// every `Effect.provide`, defeating the query caching. Mirrors VertexAiLive.
let cachedSearch: CardFunctionSearch | null = null;

const makeCachedSearch = Effect.gen(function* () {
  if (cachedSearch !== null) return cachedSearch;
  const [cards, functions, index, parser, pool, profiles, quota, vertex] = yield* Effect.all([
    CardSearchTag,
    CardFunctionQueriesTag,
    EmbeddingIndexTag,
    ParserTag,
    StandardCardPool,
    ArchetypeProfilesTag,
    CardSearchQuotaStoreTag,
    VertexAiTag,
  ]);
  cachedSearch = makeCardFunctionSearch({ cards, functions, index, parser, pool, profiles, quota, vertex });
  return cachedSearch;
});

/** Search service alone — internal seam for tests; not exported from the package root. */
export const CardFunctionSearchLayer = Layer.effect(CardFunctionSearchTag, makeCachedSearch);

/**
 * Fully wired: one Layer, no further `Layer.provide` needed. The dependency
 * graph is an internal detail of @pokedojo/db, so adding a dependency to the
 * search service must not break callers.
 */
export const CardFunctionSearchLive = CardFunctionSearchLayer.pipe(
  Layer.provide(StandardCardPoolLive),
  Layer.provide(CardFunctionQueriesLayer),
  Layer.provide(EmbeddingIndexLive),
  Layer.provide(ArchetypeProfileQueriesLayer),
  Layer.provide(CardFunctionQueryParserLive),
  Layer.provide(CardSearchLayer),
  Layer.provide(VertexAiLive),
  Layer.provide(CardSearchQuotaStoreLive),
  Layer.provide(FirestoreClientLive),
);
