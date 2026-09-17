import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";

import { DecklistSource } from "../context-resolver.js";
import {
  DecklistFirestoreClient,
  DecklistSourceLive,
  type StandingDoc,
} from "../decklist-source-firestore.js";

// ---------------------------------------------------------------------------
// Test fixtures
// ---------------------------------------------------------------------------

const hedrickStanding: StandingDoc = {
  decklist: {
    energy: [{ count: 6, name: "Psychic Energy", number: "5", set: "SVE" }],
    pokemon: [
      { count: 3, name: "Dragapult ex", number: "130", set: "TWM" },
      { count: 4, name: "Drakloak", number: "129", set: "TWM" },
      { count: 4, name: "Dreepy", number: "128", set: "TWM" },
    ],
    trainer: [
      { count: 4, name: "Arven", number: "186", set: "SVI" },
      { count: 2, name: "Boss's Orders", number: "172", set: "PAL" },
    ],
  },
  division: "masters",
  name: "Andrew Hedrick [US]",
  placing: 1,
  tournamentId: "203",
};

const rutledgeStanding: StandingDoc = {
  decklist: {
    energy: [{ count: 4, name: "Grass Energy", number: "1", set: "SVE" }],
    pokemon: [
      { count: 3, name: "Raging Bolt ex", number: "123", set: "TEF" },
      { count: 2, name: "Sandy Shocks ex", number: "82", set: "PAR" },
    ],
    trainer: [
      { count: 4, name: "Professor's Research", number: "190", set: "SVI" },
    ],
  },
  division: "masters",
  name: "Preston Rutledge [US]",
  placing: 4,
  tournamentId: "203",
};

const noDecklistStanding: StandingDoc = {
  decklist: null,
  division: "masters",
  name: "Ghost Player [US]",
  placing: 99,
  tournamentId: "203",
};

// ---------------------------------------------------------------------------
// Mock Firestore Client
// ---------------------------------------------------------------------------

function makeTestLayer(standings: readonly StandingDoc[]) {
  const mockClient = Layer.succeed(DecklistFirestoreClient, {
    getVideoMetadata: () => Effect.succeed(null),
    queryStandings: () => Effect.succeed(standings),
  });
  return DecklistSourceLive.pipe(Layer.provide(mockClient));
}

function runWithStandings(standings: readonly StandingDoc[]) {
  const layer = makeTestLayer(standings);
  return <A, E>(effect: Effect.Effect<A, E, DecklistSource>) =>
    Effect.runPromise(Effect.provide(effect, layer));
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("DecklistSourceLive", () => {
  it("resolves decklists for two matching players", async () => {
    const run = runWithStandings([hedrickStanding, rutledgeStanding]);
    const result = await run(
      Effect.gen(function* () {
        const source = yield* DecklistSource;
        return yield* source.fetchDecklists({
          player1: "ANDREW HEDRICK",
          player2: "PRESTON RUTLEDGE",
          tournamentId: "0000203",
        });
      }),
    );

    expect(result.deckA).toHaveLength(6); // 3 pokemon + 2 trainer + 1 energy
    expect(result.deckB).toHaveLength(4); // 2 pokemon + 1 trainer + 1 energy
    expect(result.deckA[0]).toEqual({
      cardId: "sv06-130",
      count: 3,
      name: "Dragapult ex",
      set: "TWM",
    });
  });

  it("normalizes tournament ID (strips leading zeros)", async () => {
    const run = runWithStandings([hedrickStanding, rutledgeStanding]);
    const result = await run(
      Effect.gen(function* () {
        const source = yield* DecklistSource;
        return yield* source.fetchDecklists({
          player1: "Andrew Hedrick",
          player2: "Preston Rutledge",
          tournamentId: "0000203",
        });
      }),
    );

    // If it works, the normalization handled "0000203" → "203" matching
    expect(result.deckA.length).toBeGreaterThan(0);
  });

  it("matches player names case-insensitively", async () => {
    const run = runWithStandings([hedrickStanding, rutledgeStanding]);
    const result = await run(
      Effect.gen(function* () {
        const source = yield* DecklistSource;
        return yield* source.fetchDecklists({
          player1: "andrew hedrick",
          player2: "preston rutledge",
          tournamentId: "203",
        });
      }),
    );

    expect(result.deckA.length).toBeGreaterThan(0);
    expect(result.deckB.length).toBeGreaterThan(0);
  });

  it("fails with DecklistNotFoundError when player1 not found", async () => {
    const result = await Effect.runPromise(
      Effect.either(
        Effect.provide(
          Effect.gen(function* () {
            const source = yield* DecklistSource;
            return yield* source.fetchDecklists({
              player1: "NONEXISTENT PLAYER",
              player2: "ANDREW HEDRICK",
              tournamentId: "203",
            });
          }),
          makeTestLayer([hedrickStanding, rutledgeStanding]),
        ),
      ),
    );

    expect(result._tag).toBe("Left");
    if (result._tag === "Left") {
      expect(result.left._tag).toBe("DecklistNotFoundError");
      expect(result.left.message).toContain("NONEXISTENT PLAYER");
    }
  });

  it("fails with DecklistNotFoundError when player2 not found", async () => {
    const result = await Effect.runPromise(
      Effect.either(
        Effect.provide(
          Effect.gen(function* () {
            const source = yield* DecklistSource;
            return yield* source.fetchDecklists({
              player1: "ANDREW HEDRICK",
              player2: "NOBODY HERE",
              tournamentId: "203",
            });
          }),
          makeTestLayer([hedrickStanding, rutledgeStanding]),
        ),
      ),
    );

    expect(result._tag).toBe("Left");
    if (result._tag === "Left") {
      expect(result.left._tag).toBe("DecklistNotFoundError");
      expect(result.left.message).toContain("NOBODY HERE");
    }
  });

  it("fails when player has no decklist", async () => {
    const result = await Effect.runPromise(
      Effect.either(
        Effect.provide(
          Effect.gen(function* () {
            const source = yield* DecklistSource;
            return yield* source.fetchDecklists({
              player1: "GHOST PLAYER",
              player2: "ANDREW HEDRICK",
              tournamentId: "203",
            });
          }),
          makeTestLayer([hedrickStanding, noDecklistStanding]),
        ),
      ),
    );

    expect(result._tag).toBe("Left");
    if (result._tag === "Left") {
      expect(result.left._tag).toBe("DecklistNotFoundError");
      expect(result.left.message).toContain("no decklist");
    }
  });

  it("emits canonical tcgdex doc ids as cardId", async () => {
    const run = runWithStandings([hedrickStanding, rutledgeStanding]);
    const result = await run(
      Effect.gen(function* () {
        const source = yield* DecklistSource;
        return yield* source.fetchDecklists({
          player1: "ANDREW HEDRICK",
          player2: "PRESTON RUTLEDGE",
          tournamentId: "203",
        });
      }),
    );

    // Known Live codes resolve via the set catalog; never an old `{LIVE}-{n}` key
    for (const card of [...result.deckA, ...result.deckB]) {
      expect(card.cardId).toMatch(/^[a-z0-9.-]+-[A-Za-z0-9]+$/);
      expect(card.cardId).not.toMatch(/^[A-Z]{2,4}-\d+$/);
    }
  });
});
