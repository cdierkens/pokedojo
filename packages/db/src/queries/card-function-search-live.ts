/**
 * CardFunctionSearch — hybrid retrieval fusing dense, sparse, structured, and
 * usage modalities. Pure scoring lives in @pokedojo/logic; this file wires the
 * Effect services together.
 */
import type {
  CardFace,
  CardFunctionQueryAttributes,
  CardFunctionResult,
  CardRepository,
  ParsedCardFunctionQuery,
} from "@pokedojo/logic";
import type { CardFunctionEntry } from "@pokedojo/types";

import {
  CardRepository as CardRepositoryTag,
  fuseScore,
  keepLatestPerName,
  normalizeEnergyType,
  RepositoryError,
  sparseTokenScore,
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

import { EmbeddingIndex as EmbeddingIndexTag } from "../embeddings/embedding-index.js";
import { VertexAiService as VertexAiTag } from "../llm/vertex.js";
import { ArchetypeProfileQueries as ArchetypeProfilesTag } from "./archetype-profiles.js";
import { CardFunctionQueryParser as ParserTag } from "./card-function-parser.js";
import { CardFunctionSearchError, CardFunctionSearch as CardFunctionSearchTag } from "./card-function-search.js";
import { CardFunctionQueries as CardFunctionQueriesTag } from "./card-functions.js";
import { CardSearch as CardSearchTag } from "./card-search.js";

const DENSE_TOPK = 200;
const MAX_CANDIDATES = 500;

export interface CardFunctionSearchDeps {
  readonly cards: CardSearch;
  readonly functions: CardFunctionQueries;
  readonly index: EmbeddingIndex;
  readonly parser: CardFunctionQueryParser;
  readonly profiles: ArchetypeProfileQueries;
  readonly repository: CardRepository;
  readonly vertex: VertexAiService;
}

interface ScoredCandidate {
  readonly dense: number | undefined;
  readonly matchedEntries: readonly CardFunctionEntry[];
  readonly matchedStrength: number;
  readonly result: CardFunctionResult;
  readonly score: number;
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
  const { cards, functions, index, parser, profiles, repository, vertex } = deps;

  // The H-on name set only changes on set release, so cache it for the service
  // lifetime instead of materializing it on every query.
  let legalNamesCache: null | Set<string> = null;
  const getLegalNames = (): Effect.Effect<Set<string>, RepositoryError> =>
    Effect.gen(function* () {
      if (legalNamesCache !== null) return legalNamesCache;
      const names = yield* repository.getAllStandardCardNames();
      legalNamesCache = new Set(names);
      return legalNamesCache;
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

  return {
    search: (query) =>
      Effect.gen(function* () {
        const limit = query.limit ?? 20;
        // Standard legality is name-based (a name is legal iff it has an H-on
        // printing), and only H-on printings are returned below.

        let parsed: null | ParsedCardFunctionQuery = null;
        if (query.text) {
          const attempt = yield* parser.parse(query.text).pipe(Effect.either);
          parsed = attempt._tag === "Right" ? attempt.right : null;
        }

        const qFunctions = query.functions ?? parsed?.functions ?? [];
        // Explicit `query.attributes` win over parser-derived attributes — a
        // caller's hard filter is authoritative over the LLM's interpretation.
        const qAttrs: CardFunctionQueryAttributes = { ...(parsed?.attributes ?? {}), ...(query.attributes ?? {}) };
        const rawFree = parsed?.freeTextForVector ?? query.text ?? "";
        const freeText = rawFree.trim() === "" ? (query.text ?? "") : rawFree;
        const weights = weightsForTilt(parsed?.tilt ?? "none");

        yield* Effect.logDebug(
          `cardSearch parsed: functions=[${qFunctions.map((f) => f.function).join(", ")}] freeText="${freeText}" tilt=${parsed?.tilt ?? "none"} attrs=${JSON.stringify(qAttrs)}`,
        );

        const candidateIds = new Set<string>();

        const functionIdSets = yield* Effect.all(
          qFunctions.map((f) => functions.findByFunction(f.function, DENSE_TOPK)),
        );
        for (const ids of functionIdSets) for (const id of ids) candidateIds.add(id);

        const tokens = tokenize(freeText);
        const sparseCards = tokens.length > 0
          ? yield* cards.searchByTokens(tokens, { limit: DENSE_TOPK })
          : [];
        for (const c of sparseCards) candidateIds.add(c.docId);

        let denseScored: readonly ScoredCard[] = [];
        if (freeText !== "") {
          const denseAttempt = yield* Effect.gen(function* () {
            const vec = yield* vertex.embedText(freeText);
            return yield* index.search(vec, DENSE_TOPK);
          }).pipe(Effect.either);
          denseScored = denseAttempt._tag === "Right" ? denseAttempt.right : [];
        }
        for (const s of denseScored) candidateIds.add(s.cardId);

        // An attribute-only query (hard filters, no function and no free text)
        // has no function/sparse/dense candidates, so enumerate the standard
        // pool and let `matchesAttributes` filter it.
        const attributeOnly = qFunctions.length === 0 && freeText === "" && Object.keys(qAttrs).length > 0;

        let ids: readonly string[];
        let cardDocs: readonly CardSearchResult[];
        if (attributeOnly) {
          const attempt = yield* cards.listStandard().pipe(Effect.either);
          cardDocs = attempt._tag === "Right" ? attempt.right : [];
          ids = cardDocs.map((c) => c.docId);
        } else {
          ids = [...candidateIds].slice(0, MAX_CANDIDATES);
          cardDocs = (yield* Effect.all(ids.map((id) => cards.getByDocId(id)), { concurrency: "unbounded" }))
            .filter((c): c is CardSearchResult => c !== null);
        }

        yield* Effect.logDebug(
          `cardSearch modalities: dense=${denseScored.length > 0} sparse=${tokens.length > 0} structured=${qFunctions.length > 0} usage=${query.usageArchetype !== undefined} candidates=${ids.length}`,
        );

        const entriesByCard = qFunctions.length > 0
          ? new Map(yield* functions.getForCards(ids))
          : new Map<string, readonly CardFunctionEntry[]>();

        const allProfiles = query.usageArchetype ? yield* profiles.listAll() : [];

        const legalNames = yield* getLegalNames();
        const playRates = yield* getPlayRates();

        const denseMap = new Map(denseScored.map((s) => [s.cardId, s.score]));
        const scored: ScoredCandidate[] = [];

        for (const card of cardDocs) {
          if (!legalNames.has(card.name)) continue;
          if (card.regulationMark === null || card.regulationMark < "H") continue;
          if (query.evolveFrom !== undefined && card.evolveFrom !== query.evolveFrom) continue;
          if (query.dexId !== undefined && (!card.dexId?.includes(query.dexId))) continue;
          if (!matchesAttributes(card, qAttrs)) continue;

          const entries = entriesByCard.get(card.docId) ?? [];
          const matchedEntries = entries.filter((e) => qFunctions.some((f) => entryMatches(e, f.function, f.target)));

          if (qFunctions.length > 0 && matchedEntries.length === 0) continue;

          const matchedFnCount = qFunctions.filter((f) =>
            entries.some((e) => entryMatches(e, f.function, f.target)),
          ).length;
          const structured = qFunctions.length > 0 ? matchedFnCount / qFunctions.length : 1;
          const sparse = tokens.length > 0 ? sparseTokenScore(card.searchTokens, tokens) : undefined;
          const dense = denseMap.get(card.docId);
          const usage = usageBoost(card.name, allProfiles, query.usageArchetype);

          const score = fuseScore({ dense, sparse, structured, usage }, weights);
          const matchedStrength = matchedEntries.reduce((max, e) => Math.max(max, e.strength), 0);
          const playRate = playRates.get(card.name) ?? 0;

          scored.push({
            dense,
            matchedEntries,
            matchedStrength,
            result: {
              card: toCardFace(card),
              cardId: card.docId,
              category: card.category,
              matchedArchetypes: usage !== undefined ? [{ archetype: query.usageArchetype ?? "", inclusion: usage }] : [],
              matchedEntries,
              name: card.name,
              playRate,
              regulationMark: card.regulationMark,
              score,
              setName: card.setName,
              stage: card.stage,
              types: card.types,
            },
            score,
            sparse,
            usage,
          });
        }

        scored.sort((a, b) =>
          (b.score - a.score)
          || (b.result.playRate - a.result.playRate)
          || ((b.dense ?? -1) - (a.dense ?? -1))
          || ((b.sparse ?? -1) - (a.sparse ?? -1))
          || ((b.usage ?? -1) - (a.usage ?? -1))
          || (b.matchedStrength - a.matchedStrength)
          || compareRegMark(b.result.regulationMark, a.result.regulationMark),
        );

        return keepLatestPerName(scored.map((s) => s.result)).slice(0, limit);
      }).pipe(
        Effect.mapError((cause) =>
          new CardFunctionSearchError({
            cause,
            message: cause instanceof Error ? cause.message : String(cause),
          }),
        ),
      ),
  };
}

/** Project a search result into its physical card face. */
export function toCardFace(card: CardSearchResult): CardFace {
  return {
    abilities: card.abilities,
    attacks: card.attacks,
    effect: card.effect,
    energyType: card.energyType,
    evolveFrom: card.evolveFrom,
    hp: card.hp,
    image: card.image,
    localId: card.localId,
    name: card.name,
    rarity: card.rarity,
    regulationMark: card.regulationMark,
    resistances: card.resistances,
    retreat: card.retreat,
    setId: card.setId,
    setName: card.setName,
    stage: card.stage,
    subtypes: card.subtypes,
    suffix: card.suffix,
    trainerType: card.trainerType,
    types: card.types,
    weaknesses: card.weaknesses,
  };
}

function compareRegMark(a: null | string, b: null | string): number {
  const x = a ?? "";
  const y = b ?? "";
  return x === y ? 0 : x > y ? 1 : -1;
}

function entryMatches(entry: CardFunctionEntry, fn: string, target?: string): boolean {
  if (entry.function !== fn) return false;
  if (target === undefined) return true;
  if (entry.target === null) return true;
  return entry.target.toLowerCase() === target.toLowerCase();
}

function eqInsensitive(a: null | string, b: null | string): boolean {
  return a !== null && b !== null && a.toLowerCase() === b.toLowerCase();
}

function matchesAttributes(card: CardSearchResult, attrs: CardFunctionQueryAttributes): boolean {
  if (attrs.category !== undefined && !eqInsensitive(card.category, attrs.category)) return false;
  if (attrs.stage !== undefined && !eqInsensitive(card.stage, attrs.stage)) return false;
  if (attrs.type !== undefined) {
    const canonical = normalizeEnergyType(attrs.type);
    const matches = canonical !== undefined && (card.types?.some((t) => t.toLowerCase() === canonical) ?? false);
    if (!matches) return false;
  }
  if (attrs.attackEnergy !== undefined) {
    const canonical = normalizeEnergyType(attrs.attackEnergy);
    const matches = canonical !== undefined
      && (card.attacks?.some((a) => a.cost?.some((c) => c.toLowerCase() === canonical)) ?? false);
    if (!matches) return false;
  }
  if (attrs.hpMin !== undefined && (card.hp === null || card.hp < attrs.hpMin)) return false;
  if (attrs.hpMax !== undefined && (card.hp === null || card.hp > attrs.hpMax)) return false;
  if (attrs.retreatMax !== undefined && (card.retreat === null || card.retreat > attrs.retreatMax)) return false;
  return true;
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

export const CardFunctionSearchLive = Layer.effect(
  CardFunctionSearchTag,
  Effect.all([CardSearchTag, CardFunctionQueriesTag, EmbeddingIndexTag, ArchetypeProfilesTag, ParserTag, VertexAiTag, CardRepositoryTag]).pipe(
    Effect.map(([cards, functions, index, profiles, parser, vertex, repository]) =>
      makeCardFunctionSearch({ cards, functions, index, parser, profiles, repository, vertex }),
    ),
  ),
);
