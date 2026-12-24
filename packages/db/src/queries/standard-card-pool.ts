import type { CardRepository, RepositoryError, Ruleset } from "@pokedojo/logic";

import { CardRepository as CardRepositoryTag, isBasicEnergyName, isLegalPrinting, RULESET_RULES } from "@pokedojo/logic";
import { Cause, Context, Deferred, Effect, Exit, FiberId, Layer } from "effect";

import type { CardSearch, CardSearchQueryError, CardSearchResult } from "./card-search.js";

import { FirestoreClientLive } from "../firestore-client.js";
import { CardRepositoryLayer } from "./card-repository-firestore.js";
import { CardSearchLayer } from "./card-search-firestore.js";
import { CardSearch as CardSearchTag } from "./card-search.js";
import { FirestoreConnectionError } from "./errors.js";

export const STANDARD_POOL_TTL_MS = 60 * 60 * 1000;

export interface StandardCardPoolData {
  readonly byId: ReadonlyMap<string, CardSearchResult>;
  readonly cards: readonly CardSearchResult[];
}

export interface StandardCardPoolOptions {
  readonly includeBasicEnergy: boolean;
  readonly ruleset: Ruleset;
}

export interface StandardCardPoolService {
  readonly get: (
    options: StandardCardPoolOptions,
  ) => Effect.Effect<StandardCardPoolData, CardSearchQueryError | RepositoryError>;
}

export const StandardCardPool = Context.GenericTag<StandardCardPoolService>("@pokedojo/StandardCardPool");

export interface StandardCardPoolDeps {
  readonly cache?: Map<string, Timed<StandardCardPoolData>>;
  readonly cards: CardSearch;
  readonly now?: () => number;
  readonly repository: CardRepository;
}

interface Timed<T> {
  readonly loadedAt: number;
  readonly value: T;
}

/**
 * Shared TTL-cached Standard pool. The default (no basic Energy) preserves the
 * existing Card Search pool; the builder opts into basic Energy printings.
 */
export function makeStandardCardPool(deps: StandardCardPoolDeps): StandardCardPoolService {
  const now = deps.now ?? (() => Date.now());
  const cache = deps.cache ?? new Map<string, Timed<StandardCardPoolData>>();
  const inFlight = new Map<
    string,
    Deferred.Deferred<StandardCardPoolData, CardSearchQueryError | RepositoryError>
  >();

  const load = (options: StandardCardPoolOptions) =>
    Effect.gen(function* () {
      const rules = RULESET_RULES[options.ruleset];
      const standardEffect = deps.cards.listStandard(
        rules.regMarkMin === null ? {} : { regMarkMin: rules.regMarkMin },
      );
      const basicEffect = options.includeBasicEnergy
        ? deps.cards.listBasicEnergy()
        : Effect.succeed<CardSearchResult[]>([]);
      const namesEffect =
        options.ruleset === "standard"
          ? deps.repository.getAllStandardCardNames()
          : Effect.succeed<null | readonly string[]>(null);
      const [all, basics, standardNames] = yield* Effect.all([standardEffect, basicEffect, namesEffect], {
        concurrency: "unbounded",
      });
      const names =
        standardNames ??
        [...new Set(all.filter((c) => isLegalPrinting(c, options.ruleset)).map((c) => c.name))];
      const legalNames = new Set(names);
      const legal = all.filter((c) => legalNames.has(c.name) && isLegalPrinting(c, options.ruleset));

      let cards = legal;
      if (options.includeBasicEnergy) {
        const filteredBasics = basics.filter((c) => isBasicEnergyName(c.name));
        const byDocId = new Map(legal.map((c) => [c.docId, c]));
        for (const basic of filteredBasics) {
          if (!byDocId.has(basic.docId)) byDocId.set(basic.docId, basic);
        }
        cards = [...byDocId.values()];
      }

      return {
        byId: new Map(cards.map((c) => [c.docId, c])),
        cards,
      } satisfies StandardCardPoolData;
    });

  return {
    get: (options) =>
      Effect.gen(function* () {
        const key = `${options.ruleset}:${options.includeBasicEnergy ? "energy" : "no-energy"}`;
        const hit = cache.get(key);
        if (hit !== undefined && now() - hit.loadedAt < STANDARD_POOL_TTL_MS) return hit.value;
        const existing = inFlight.get(key);
        if (existing !== undefined) return yield* Deferred.await(existing);

        const deferred = Deferred.unsafeMake<
          StandardCardPoolData,
          CardSearchQueryError | RepositoryError
        >(FiberId.none);
        inFlight.set(key, deferred);
        return yield* Effect.gen(function* () {
          const exit = yield* Effect.exit(load(options));
          if (Exit.isSuccess(exit)) {
            cache.set(key, { loadedAt: now(), value: exit.value });
            return exit.value;
          }
          return yield* Effect.failCause(exit.cause);
        }).pipe(
          Effect.onExit((exit) => {
            inFlight.delete(key);
            if (Exit.isFailure(exit) && Cause.isInterruptedOnly(exit.cause)) {
              return Deferred.fail(
                deferred,
                new FirestoreConnectionError("standardPool.get", new Error("load interrupted")),
              );
            }
            return Deferred.done(deferred, exit);
          }),
        );
      }),
  };
}

let sharedPool: null | StandardCardPoolService = null;

const makeCachedStandardCardPool = Effect.gen(function* () {
  if (sharedPool !== null) return sharedPool;
  const [cards, repository] = yield* Effect.all([CardSearchTag, CardRepositoryTag]);
  sharedPool = makeStandardCardPool({ cards, repository });
  return sharedPool;
});

/** Clear the module singleton; tests call this before (and optionally after) singleton assertions. */
export function resetStandardPoolCacheForTests(): void {
  sharedPool = null;
}

/** Internal seam: the singleton service over caller-provided CardSearch/CardRepository layers. */
export const StandardCardPoolLayer = Layer.effect(StandardCardPool, makeCachedStandardCardPool);

export const StandardCardPoolLive = StandardCardPoolLayer.pipe(
  Layer.provide(CardSearchLayer),
  Layer.provide(CardRepositoryLayer),
  Layer.provide(FirestoreClientLive),
);
