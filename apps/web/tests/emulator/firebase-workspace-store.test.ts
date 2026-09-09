import type { Deck } from "@pokedojo/types";

import { WorkspaceStoreError } from "@pokedojo/logic";
import { Effect, Option } from "effect";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth, signInAnonymously } from "firebase/auth";
import { connectFirestoreEmulator, doc, getFirestore, setDoc } from "firebase/firestore";
import { beforeAll, describe, expect, it } from "vitest";

import { makeFirebaseWorkspaceStore } from "../../app/lib/firebase-workspace-store";

const app = initializeApp(
  { apiKey: "demo-api-key", projectId: "demo-pokedojo" },
  "workspace-store-test",
);
const auth = getAuth(app);
const db = getFirestore(app);
connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
connectFirestoreEmulator(db, "127.0.0.1", 8080);

let uid = "";

beforeAll(async () => {
  const credential = await signInAnonymously(auth);
  uid = credential.user.uid;
});

function makeStore() {
  return makeFirebaseWorkspaceStore(db, Effect.succeed(uid));
}

function sampleDeck(id: string, updatedAt: number): Deck {
  return {
    archetype: null,
    createdAt: updatedAt,
    currentVersionId: `${id}-v1`,
    format: "standard",
    id,
    name: `Deck ${id}`,
    notes: "",
    parentDeckId: null,
    updatedAt,
  };
}

describe("firebase workspace store — decks", () => {
  it("round-trips a deck", async () => {
    const store = makeStore();
    await Effect.runPromise(store.saveDeck(sampleDeck("d1", 100)));
    const loaded = await Effect.runPromise(store.getDeck("d1"));
    expect(Option.isSome(loaded)).toBe(true);
    if (Option.isSome(loaded)) {
      expect(loaded.value.name).toBe("Deck d1");
    }
  });

  it("returns none for a missing deck", async () => {
    const store = makeStore();
    const loaded = await Effect.runPromise(store.getDeck("missing"));
    expect(Option.isNone(loaded)).toBe(true);
  });

  it("lists decks newest-updated first", async () => {
    const store = makeStore();
    await Effect.runPromise(store.saveDeck(sampleDeck("older", 200)));
    await Effect.runPromise(store.saveDeck(sampleDeck("newer", 300)));
    const decks = await Effect.runPromise(store.listDecks);
    const ids = decks.map((d) => d.id);
    expect(ids.indexOf("newer")).toBeLessThan(ids.indexOf("older"));
  });

  it("deletes a deck", async () => {
    const store = makeStore();
    await Effect.runPromise(store.saveDeck(sampleDeck("doomed", 100)));
    await Effect.runPromise(store.deleteDeck("doomed"));
    const loaded = await Effect.runPromise(store.getDeck("doomed"));
    expect(Option.isNone(loaded)).toBe(true);
  });

  it("round-trips versions and games for a deck", async () => {
    const store = makeStore();
    await Effect.runPromise(store.saveDeck(sampleDeck("d2", 100)));
    await Effect.runPromise(
      store.saveDeckVersion({
        changeNote: "first",
        createdAt: 100,
        deckId: "d2",
        decklist: {
          sections: [
            {
              entries: [
                { count: 4, name: "Slowpoke", ref: { collectorNumber: "1", setCode: "SSP" } },
              ],
              type: "Pokémon",
            },
          ],
        },
        id: "d2-v1",
      }),
    );
    await Effect.runPromise(
      store.saveDeckVersion({
        changeNote: "second",
        createdAt: 200,
        deckId: "d2",
        decklist: {
          sections: [
            {
              entries: [
                { count: 4, name: "Slowpoke", ref: { collectorNumber: "1", setCode: "SSP" } },
                { count: 1, name: "Slowking", ref: { collectorNumber: "2", setCode: "SSP" } },
              ],
              type: "Pokémon",
            },
          ],
        },
        id: "d2-v2",
      }),
    );
    await Effect.runPromise(
      store.saveGame({
        createdAt: 300,
        deckId: "d2",
        deckVersionId: "d2-v2",
        id: "d2-g1",
        localPlayerName: null,
        opponentArchetype: null,
        opponentArchetypeDetected: null,
        opponentName: "TestOpponent",
        rawLog: "Setup",
        summary: {
          firstKnockoutBy: null,
          knockoutsByPlayer: { opponent: 0, self: 0 },
          prizesByPlayer: { opponent: 0, self: 0 },
          totalEntries: 1,
          turnCount: 1,
          winner: "self",
        },
      }),
    );

    const versions = await Effect.runPromise(store.listVersionsForDeck("d2"));
    expect(versions.map((v) => v.id)).toEqual(["d2-v1", "d2-v2"]);

    const version = await Effect.runPromise(store.getDeckVersion("d2-v1"));
    expect(Option.isSome(version)).toBe(true);

    const games = await Effect.runPromise(store.listGamesForDeck("d2"));
    expect(games.map((g) => g.id)).toEqual(["d2-g1"]);

    const game = await Effect.runPromise(store.getGame("d2-g1"));
    expect(Option.isSome(game)).toBe(true);

    await Effect.runPromise(store.deleteGame("d2-g1"));
    await Effect.runPromise(store.deleteDeckVersion("d2-v1"));
    expect(
      Option.isNone(await Effect.runPromise(store.getGame("d2-g1"))),
    ).toBe(true);
    expect(
      Option.isNone(await Effect.runPromise(store.getDeckVersion("d2-v1"))),
    ).toBe(true);
  });

  it("migrates a legacy text-only version on read", async () => {
    const store = makeStore();
    await Effect.runPromise(store.saveDeck(sampleDeck("d3", 100)));
    await setDoc(doc(db, "workspaces", uid, "versions", "d3-v1"), {
      changeNote: "legacy",
      createdAt: 100,
      deckId: "d3",
      decklistText: "Pokémon: 4\n4 Slowpoke SSP 1\n",
      id: "d3-v1",
    });

    const version = await Effect.runPromise(store.getDeckVersion("d3-v1"));
    expect(Option.isSome(version)).toBe(true);
    if (Option.isSome(version)) {
      expect(version.value).toMatchObject({
        decklist: {
          sections: [
            {
              entries: [
                { count: 4, name: "Slowpoke", ref: { collectorNumber: "1", setCode: "SSP" } },
              ],
              type: "Pokémon",
            },
          ],
        },
        id: "d3-v1",
      });
    }
  });

  it("fails with WorkspaceStoreError when the uid effect fails", async () => {
    const store = makeFirebaseWorkspaceStore(
      db,
      Effect.fail(new WorkspaceStoreError({ message: "not signed in" })),
    );
    const result = await Effect.runPromise(Effect.either(store.listDecks));
    expect(result._tag).toBe("Left");
  });
});
