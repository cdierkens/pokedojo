import type { WorkspaceStoreService } from "@pokedojo/logic";
import type { Deck, DeckVersion, Game } from "@pokedojo/types";
import type { Firestore } from "firebase/firestore";

import { WorkspaceStoreError } from "@pokedojo/logic";
import { DeckSchema, DeckVersionSchema, GameSchema } from "@pokedojo/types";
import { Effect, Option, Schema } from "effect";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  where,
} from "firebase/firestore";

const decodeDeck = Schema.decodeUnknown(DeckSchema, { onExcessProperty: "ignore" });
const decodeDeckVersion = Schema.decodeUnknown(DeckVersionSchema, { onExcessProperty: "ignore" });
const decodeGame = Schema.decodeUnknown(GameSchema, { onExcessProperty: "ignore" });

/**
 * Firestore-backed `WorkspaceStore` implementation.
 *
 * Documents live at `workspaces/{uid}/{decks|versions|games}/{id}` and
 * are decoded on read so shape drift surfaces as `WorkspaceStoreError`.
 * Offline behaviour comes from the Firestore client cache configured in
 * `firebase.client.ts` — this module owns no sync logic.
 */
export function makeFirebaseWorkspaceStore(
  db: Firestore,
  uid: Effect.Effect<string, WorkspaceStoreError>,
): WorkspaceStoreService {
  return {
    deleteDeck: (id) =>
      Effect.gen(function* () {
        const owner = yield* uid;
        yield* wrap(
          () => deleteDoc(doc(db, "workspaces", owner, "decks", id)),
          "deleteDeck failed",
        );
      }),

    deleteDeckVersion: (id) =>
      Effect.gen(function* () {
        const owner = yield* uid;
        yield* wrap(
          () => deleteDoc(doc(db, "workspaces", owner, "versions", id)),
          "deleteDeckVersion failed",
        );
      }),

    deleteGame: (id) =>
      Effect.gen(function* () {
        const owner = yield* uid;
        yield* wrap(
          () => deleteDoc(doc(db, "workspaces", owner, "games", id)),
          "deleteGame failed",
        );
      }),

    getDeck: (id) =>
      Effect.gen(function* () {
        const owner = yield* uid;
        const snap = yield* wrap(
          () => getDoc(doc(db, "workspaces", owner, "decks", id)),
          "getDeck failed",
        );
        if (!snap.exists()) return Option.none<Deck>();
        const decoded = yield* decodeDeck(snap.data()).pipe(
          Effect.mapError((cause) => fail("getDeck: decode failed", cause)),
        );
        return Option.some(decoded);
      }),

    getDeckVersion: (id) =>
      Effect.gen(function* () {
        const owner = yield* uid;
        const snap = yield* wrap(
          () => getDoc(doc(db, "workspaces", owner, "versions", id)),
          "getDeckVersion failed",
        );
        if (!snap.exists()) return Option.none<DeckVersion>();
        const decoded = yield* decodeDeckVersion(snap.data()).pipe(
          Effect.mapError((cause) => fail("getDeckVersion: decode failed", cause)),
        );
        return Option.some(decoded);
      }),

    getGame: (id) =>
      Effect.gen(function* () {
        const owner = yield* uid;
        const snap = yield* wrap(
          () => getDoc(doc(db, "workspaces", owner, "games", id)),
          "getGame failed",
        );
        if (!snap.exists()) return Option.none<Game>();
        const decoded = yield* decodeGame(snap.data()).pipe(
          Effect.mapError((cause) => fail("getGame: decode failed", cause)),
        );
        return Option.some(decoded);
      }),

    listDecks: Effect.gen(function* () {
      const owner = yield* uid;
      const snaps = yield* wrap(
        () => getDocs(collection(db, "workspaces", owner, "decks")),
        "listDecks failed",
      );
      const decoded = yield* Effect.all(
        snaps.docs.map((d) =>
          decodeDeck(d.data()).pipe(
            Effect.mapError((cause) => fail("listDecks: decode failed", cause)),
          ),
        ),
      );
      return [...decoded].sort((a, b) => b.updatedAt - a.updatedAt);
    }),

    listGamesForDeck: (deckId) =>
      Effect.gen(function* () {
        const owner = yield* uid;
        const snaps = yield* wrap(
          () =>
            getDocs(
              query(
                collection(db, "workspaces", owner, "games"),
                where("deckId", "==", deckId),
              ),
            ),
          "listGamesForDeck failed",
        );
        const decoded = yield* Effect.all(
          snaps.docs.map((d) =>
            decodeGame(d.data()).pipe(
              Effect.mapError((cause) =>
                fail("listGamesForDeck: decode failed", cause),
              ),
            ),
          ),
        );
        return [...decoded].sort((a, b) => b.createdAt - a.createdAt);
      }),

    listVersionsForDeck: (deckId) =>
      Effect.gen(function* () {
        const owner = yield* uid;
        const snaps = yield* wrap(
          () =>
            getDocs(
              query(
                collection(db, "workspaces", owner, "versions"),
                where("deckId", "==", deckId),
              ),
            ),
          "listVersionsForDeck failed",
        );
        const decoded = yield* Effect.all(
          snaps.docs.map((d) =>
            decodeDeckVersion(d.data()).pipe(
              Effect.mapError((cause) =>
                fail("listVersionsForDeck: decode failed", cause),
              ),
            ),
          ),
        );
        return [...decoded].sort((a, b) => a.createdAt - b.createdAt);
      }),

    saveDeck: (deck) =>
      Effect.gen(function* () {
        const owner = yield* uid;
        yield* wrap(
          () => setDoc(doc(db, "workspaces", owner, "decks", deck.id), deck),
          "saveDeck failed",
        );
      }),

    saveDeckVersion: (version) =>
      Effect.gen(function* () {
        const owner = yield* uid;
        yield* wrap(
          () =>
            setDoc(doc(db, "workspaces", owner, "versions", version.id), version),
          "saveDeckVersion failed",
        );
      }),

    saveGame: (game) =>
      Effect.gen(function* () {
        const owner = yield* uid;
        yield* wrap(
          () => setDoc(doc(db, "workspaces", owner, "games", game.id), game),
          "saveGame failed",
        );
      }),
  };
}

function fail(message: string, cause?: unknown) {
  return new WorkspaceStoreError({ cause, message });
}

function wrap<A>(run: () => Promise<A>, message: string) {
  return Effect.tryPromise({
    catch: (cause) => fail(message, cause),
    try: run,
  });
}
