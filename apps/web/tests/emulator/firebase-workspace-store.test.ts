import type { Deck } from "@pokedojo/types";

import { WorkspaceStoreError } from "@pokedojo/logic";
import { Effect, Option } from "effect";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth, signInAnonymously } from "firebase/auth";
import { connectFirestoreEmulator, getFirestore } from "firebase/firestore";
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

  it("fails with WorkspaceStoreError when the uid effect fails", async () => {
    const store = makeFirebaseWorkspaceStore(
      db,
      Effect.fail(new WorkspaceStoreError({ message: "not signed in" })),
    );
    const result = await Effect.runPromise(Effect.either(store.listDecks));
    expect(result._tag).toBe("Left");
  });
});
