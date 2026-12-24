import type { CardRepository } from "@pokedojo/logic";

import { CardRepository as CardRepositoryTag } from "@pokedojo/logic";
import { Deferred, Effect, Fiber, Layer } from "effect";
import { describe, expect, it } from "vitest";

import type { CardSearch, CardSearchResult } from "./card-search.js";

import { CardSearch as CardSearchTag } from "./card-search.js";
import { FirestoreConnectionError } from "./errors.js";
import {
  makeStandardCardPool,
  resetStandardPoolCacheForTests,
  STANDARD_POOL_TTL_MS,
  StandardCardPool,
  StandardCardPoolLayer,
} from "./standard-card-pool.js";

const card = (overrides: Partial<CardSearchResult> = {}): CardSearchResult => ({
  abilities: null,
  attacks: null,
  category: "Pokemon",
  dexId: null,
  docId: "sv08-076",
  effect: null,
  energyType: null,
  evolveFrom: null,
  hp: 120,
  image: null,
  liveCode: "SSP",
  localId: "076",
  name: "Attacker",
  rarity: "Double Rare",
  regulationMark: "H",
  resistances: null,
  retreat: 1,
  searchTokens: ["attacker"],
  setId: "sv08",
  setName: "Surging Sparks",
  stage: "Basic",
  subtypes: null,
  suffix: "ex",
  trainerType: null,
  types: ["Fire"],
  weaknesses: null,
  ...overrides,
});

const GRASS = card({
  category: "Energy",
  docId: "mee-001",
  energyType: "Normal",
  liveCode: "MEE",
  localId: "001",
  name: "Grass Energy",
  regulationMark: null,
  setId: "mee",
  setName: "Mega Evolution Energy",
  stage: null,
  suffix: null,
  types: null,
});

function fixture(nowRef: { value: number }) {
  const calls = { basic: 0, names: 0, standard: 0 };
  const cards: CardSearch = {
    getByDocId: () => Effect.succeed(null),
    getByRef: () => Effect.succeed(null),
    getByRefs: () => Effect.succeed([]),
    listBasicEnergy: () =>
      Effect.sync(() => {
        calls.basic++;
        return [GRASS];
      }),
    listStandard: () =>
      Effect.sync(() => {
        calls.standard++;
        return [card()];
      }),
    searchByToken: () => Effect.succeed([]),
    searchByTokens: () => Effect.succeed([]),
  };
  const repository: CardRepository = {
    getAllSets: () => Effect.die("unused"),
    getAllStandardCardNames: () =>
      Effect.sync(() => {
        calls.names++;
        return ["Attacker"];
      }),
    getCard: () => Effect.die("unused"),
    getCardsByName: () => Effect.die("unused"),
    getSetByLiveCode: () => Effect.die("unused"),
    getStandardPrintsByName: () => Effect.die("unused"),
  };
  const pool = makeStandardCardPool({ cards, now: () => nowRef.value, repository });
  return { calls, pool };
}

describe("makeStandardCardPool", () => {
  it("excludes basic Energy by default and includes it only when requested", async () => {
    const nowRef = { value: 1_000_000 };
    const { pool } = fixture(nowRef);

    const plain = await Effect.runPromise(pool.get({ includeBasicEnergy: false, ruleset: "standard" }));
    expect(plain.cards.map((c) => c.docId)).toEqual(["sv08-076"]);

    const withEnergy = await Effect.runPromise(pool.get({ includeBasicEnergy: true, ruleset: "standard" }));
    expect(withEnergy.cards.map((c) => c.docId).sort()).toEqual(["mee-001", "sv08-076"]);
  });

  it("caches per (ruleset, includeBasicEnergy) for the TTL then reloads", async () => {
    const nowRef = { value: 1_000_000 };
    const { calls, pool } = fixture(nowRef);

    await Effect.runPromise(pool.get({ includeBasicEnergy: false, ruleset: "standard" }));
    await Effect.runPromise(pool.get({ includeBasicEnergy: false, ruleset: "standard" }));
    expect(calls.standard).toBe(1);
    expect(calls.names).toBe(1);

    await Effect.runPromise(pool.get({ includeBasicEnergy: true, ruleset: "standard" }));
    expect(calls.basic).toBe(1);

    nowRef.value += STANDARD_POOL_TTL_MS + 1;
    await Effect.runPromise(pool.get({ includeBasicEnergy: false, ruleset: "standard" }));
    // The energy-opted key loaded once above, so the post-TTL reload is the third standard load.
    expect(calls.standard).toBe(3);
    expect(calls.names).toBe(3);
  });

  it("does not call listBasicEnergy when energy is not requested", async () => {
    const nowRef = { value: 1_000_000 };
    const { calls, pool } = fixture(nowRef);
    await Effect.runPromise(pool.get({ includeBasicEnergy: false, ruleset: "standard" }));
    expect(calls.basic).toBe(0);
  });

  it("shares one in-flight load across concurrent cold gets and runs sources in parallel", async () => {
    const gate = Effect.runSync(Deferred.make<void>());
    const entered = Effect.runSync(Deferred.make<void>());
    const calls = { basic: 0, names: 0, standard: 0 };
    const cards: CardSearch = {
      getByDocId: () => Effect.succeed(null),
      getByRef: () => Effect.succeed(null),
      getByRefs: () => Effect.succeed([]),
      listBasicEnergy: () =>
        Effect.sync(() => {
          calls.basic++;
          return [GRASS];
        }),
      listStandard: () =>
        Effect.gen(function* () {
          calls.standard++;
          yield* Deferred.succeed(entered, undefined);
          yield* Deferred.await(gate);
          return [card()];
        }),
      searchByToken: () => Effect.succeed([]),
      searchByTokens: () => Effect.succeed([]),
    };
    const repository: CardRepository = {
      getAllSets: () => Effect.die("unused"),
      getAllStandardCardNames: () =>
        Effect.sync(() => {
          calls.names++;
          return ["Attacker"];
        }),
      getCard: () => Effect.die("unused"),
      getCardsByName: () => Effect.die("unused"),
      getSetByLiveCode: () => Effect.die("unused"),
      getStandardPrintsByName: () => Effect.die("unused"),
    };
    const pool = makeStandardCardPool({ cards, repository });
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const f1 = yield* Effect.fork(pool.get({ includeBasicEnergy: true, ruleset: "standard" }));
        yield* Deferred.await(entered);
        const f2 = yield* Effect.fork(pool.get({ includeBasicEnergy: true, ruleset: "standard" }));
        yield* Effect.yieldNow();
        expect(calls.standard).toBe(1);
        expect(calls.basic).toBe(1);
        expect(calls.names).toBe(1);
        yield* Deferred.succeed(gate, undefined);
        return yield* Effect.all([Fiber.join(f1), Fiber.join(f2)]);
      }),
    );
    expect(result[0].cards).toHaveLength(2);
    expect(result[1].cards).toHaveLength(2);
  });

  it("evicts a failed single-flight load so the next get retries", async () => {
    let attempts = 0;
    const cards: CardSearch = {
      getByDocId: () => Effect.succeed(null),
      getByRef: () => Effect.succeed(null),
      getByRefs: () => Effect.succeed([]),
      listBasicEnergy: () => Effect.succeed([]),
      listStandard: () =>
        Effect.suspend(() => {
          attempts++;
          return attempts === 1
            ? Effect.fail(new FirestoreConnectionError("listStandard", new Error("boom")))
            : Effect.succeed([card()]);
        }),
      searchByToken: () => Effect.succeed([]),
      searchByTokens: () => Effect.succeed([]),
    };
    const repository: CardRepository = {
      getAllSets: () => Effect.die("unused"),
      getAllStandardCardNames: () => Effect.succeed(["Attacker"]),
      getCard: () => Effect.die("unused"),
      getCardsByName: () => Effect.die("unused"),
      getSetByLiveCode: () => Effect.die("unused"),
      getStandardPrintsByName: () => Effect.die("unused"),
    };
    const pool = makeStandardCardPool({ cards, repository });
    const batch = await Effect.runPromise(
      Effect.either(
        Effect.all(
          [pool.get({ includeBasicEnergy: false, ruleset: "standard" }), pool.get({ includeBasicEnergy: false, ruleset: "standard" })],
          { concurrency: "unbounded" },
        ),
      ),
    );
    expect(batch._tag).toBe("Left");
    expect(attempts).toBe(1);
    const retry = await Effect.runPromise(pool.get({ includeBasicEnergy: false, ruleset: "standard" }));
    expect(retry.cards).toHaveLength(1);
    expect(attempts).toBe(2);
  });

  it("releases the in-flight entry on a defect so later gets retry", async () => {
    let attempts = 0;
    const cards: CardSearch = {
      getByDocId: () => Effect.succeed(null),
      getByRef: () => Effect.succeed(null),
      getByRefs: () => Effect.succeed([]),
      listBasicEnergy: () => Effect.succeed([]),
      listStandard: () =>
        Effect.suspend(() => {
          attempts++;
          return attempts === 1 ? Effect.die("boom") : Effect.succeed([card()]);
        }),
      searchByToken: () => Effect.succeed([]),
      searchByTokens: () => Effect.succeed([]),
    };
    const repository: CardRepository = {
      getAllSets: () => Effect.die("unused"),
      getAllStandardCardNames: () => Effect.succeed(["Attacker"]),
      getCard: () => Effect.die("unused"),
      getCardsByName: () => Effect.die("unused"),
      getSetByLiveCode: () => Effect.die("unused"),
      getStandardPrintsByName: () => Effect.die("unused"),
    };
    const pool = makeStandardCardPool({ cards, repository });
    const first = await Effect.runPromiseExit(pool.get({ includeBasicEnergy: false, ruleset: "standard" }));
    expect(first._tag).toBe("Failure");
    const retry = await Effect.runPromise(pool.get({ includeBasicEnergy: false, ruleset: "standard" }));
    expect(retry.cards).toHaveLength(1);
    expect(attempts).toBe(2);
  });

  it("converts leader interruption into a typed failure for waiters and retries later", async () => {
    const gate = Effect.runSync(Deferred.make<void>());
    const entered = Effect.runSync(Deferred.make<void>());
    let attempts = 0;
    const cards: CardSearch = {
      getByDocId: () => Effect.succeed(null),
      getByRef: () => Effect.succeed(null),
      getByRefs: () => Effect.succeed([]),
      listBasicEnergy: () => Effect.succeed([]),
      listStandard: () =>
        Effect.suspend(() => {
          attempts++;
          if (attempts > 1) return Effect.succeed([card()]);
          return Effect.gen(function* () {
            yield* Deferred.succeed(entered, undefined);
            yield* Deferred.await(gate);
            return [card()];
          });
        }),
      searchByToken: () => Effect.succeed([]),
      searchByTokens: () => Effect.succeed([]),
    };
    const repository: CardRepository = {
      getAllSets: () => Effect.die("unused"),
      getAllStandardCardNames: () => Effect.succeed(["Attacker"]),
      getCard: () => Effect.die("unused"),
      getCardsByName: () => Effect.die("unused"),
      getSetByLiveCode: () => Effect.die("unused"),
      getStandardPrintsByName: () => Effect.die("unused"),
    };
    const pool = makeStandardCardPool({ cards, repository });
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const leader = yield* Effect.fork(pool.get({ includeBasicEnergy: false, ruleset: "standard" }));
        yield* Deferred.await(entered);
        const waiter = yield* Effect.fork(pool.get({ includeBasicEnergy: false, ruleset: "standard" }));
        yield* Effect.yieldNow();
        yield* Fiber.interrupt(leader);
        const waiterResult = yield* Effect.either(Fiber.join(waiter));
        const retry = yield* pool.get({ includeBasicEnergy: false, ruleset: "standard" });
        return { retry, waiterResult };
      }),
    );
    expect(result.waiterResult._tag).toBe("Left");
    if (result.waiterResult._tag === "Left") expect(result.waiterResult.left._tag).toBe("FirestoreConnectionError");
    expect(result.retry.cards).toHaveLength(1);
    expect(attempts).toBe(2);
  });

  it("shares one cached service singleton across layer construction and resets", async () => {
    resetStandardPoolCacheForTests();
    const cards: CardSearch = {
      getByDocId: () => Effect.succeed(null),
      getByRef: () => Effect.succeed(null),
      getByRefs: () => Effect.succeed([]),
      listBasicEnergy: () => Effect.succeed([]),
      listStandard: () => Effect.succeed([card()]),
      searchByToken: () => Effect.succeed([]),
      searchByTokens: () => Effect.succeed([]),
    };
    const repository: CardRepository = {
      getAllSets: () => Effect.die("unused"),
      getAllStandardCardNames: () => Effect.succeed(["Attacker"]),
      getCard: () => Effect.die("unused"),
      getCardsByName: () => Effect.die("unused"),
      getSetByLiveCode: () => Effect.die("unused"),
      getStandardPrintsByName: () => Effect.die("unused"),
    };
    const makeLayer = () =>
      StandardCardPoolLayer.pipe(
        Layer.provide(Layer.succeed(CardSearchTag, cards)),
        Layer.provide(Layer.succeed(CardRepositoryTag, repository)),
      );
    const getService = (layer: ReturnType<typeof makeLayer>) =>
      Effect.runPromise(Effect.gen(function* () { return yield* StandardCardPool; }).pipe(Effect.provide(layer)));
    const first = await getService(makeLayer());
    const second = await getService(makeLayer());
    expect(first).toBe(second);
    resetStandardPoolCacheForTests();
    const third = await getService(makeLayer());
    expect(third).not.toBe(first);
    resetStandardPoolCacheForTests();
  });
});
