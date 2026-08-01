import type { WorkspaceStoreService } from "@pokedojo/logic";
import type { Deck } from "@pokedojo/types";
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
  const notImplemented = (name: string) =>
    Effect.fail(fail(`${name}: not implemented`));

  return {
    deleteDeck: (id) =>
      Effect.gen(function* () {
        const owner = yield* uid;
        yield* wrap(
          () => deleteDoc(doc(db, "workspaces", owner, "decks", id)),
          "deleteDeck failed",
        );
      }),

    deleteDeckVersion: () => notImplemented("deleteDeckVersion"),
    deleteGame: () => notImplemented("deleteGame"),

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

    getDeckVersion: () => notImplemented("getDeckVersion"),
    getGame: () => notImplemented("getGame"),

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

    listGamesForDeck: () => notImplemented("listGamesForDeck"),
    listVersionsForDeck: () => notImplemented("listVersionsForDeck"),

    saveDeck: (deck) =>
      Effect.gen(function* () {
        const owner = yield* uid;
        yield* wrap(
          () => setDoc(doc(db, "workspaces", owner, "decks", deck.id), deck),
          "saveDeck failed",
        );
      }),

    saveDeckVersion: () => notImplemented("saveDeckVersion"),
    saveGame: () => notImplemented("saveGame"),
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

// Referenced by Task 5 list/get implementations; exported here so Task 4
// compiles without unused-import errors.
export const workspaceDecoders = { decodeDeckVersion, decodeGame, query, where };
