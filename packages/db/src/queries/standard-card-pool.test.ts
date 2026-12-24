import type { CardRepository } from "@pokedojo/logic";

import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";

import type { CardSearch, CardSearchResult } from "./card-search.js";

import { makeStandardCardPool, STANDARD_POOL_TTL_MS } from "./standard-card-pool.js";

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
    expect(vi).toBeDefined();
  });
});
