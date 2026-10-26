/**
 * Server-side `WorkspaceStore` backed by the admin Firestore client.
 *
 * Documents live at `workspaces/{uid}/{decks|versions|games}/{id}` — the same
 * paths and shapes as the browser adapter in `apps/web`, so existing user
 * data stays readable. The adapter is bound to one uid at construction and
 * every path is derived from it, so a store for one user cannot address
 * another user's subtree.
 *
 * Decoding follows the package decode policy: single reads surface a typed
 * failure, list reads drop and warn on malformed documents.
 */
import type { WorkspaceStoreService } from "@pokedojo/logic";
import type { Deck, DeckVersion, Game } from "@pokedojo/types";

import { Firestore } from "@google-cloud/firestore";
import { migrateDeckVersion, WorkspaceStore, WorkspaceStoreError } from "@pokedojo/logic";
import { DeckReadSchema, GameSchema } from "@pokedojo/types";
import { Effect, Layer, Option } from "effect";

import { decodeFirestoreDocOrFail, decodeFirestoreDocs, dropUndecodableDoc } from "../decode.js";
import { FirestoreClient, FirestoreClientLive } from "../firestore-client.js";

const WORKSPACES = "workspaces";
type Subcollection = "decks" | "games" | "versions";

const decodeDeckOrFail = decodeFirestoreDocOrFail(DeckReadSchema);
const decodeDecks = decodeFirestoreDocs(DeckReadSchema);
const decodeGameOrFail = decodeFirestoreDocOrFail(GameSchema);
const decodeGames = decodeFirestoreDocs(GameSchema);

const fail = (message: string, cause?: unknown) =>
  new WorkspaceStoreError({ cause, message });

const wrap = <A>(run: () => Promise<A>, message: string) =>
  Effect.tryPromise({ catch: (cause) => fail(message, cause), try: run });

interface RawDoc {
  readonly data: unknown;
  readonly id: string;
}

// Versions bypass the schema helpers because legacy text-only docs must
// pass through `migrateDeckVersion` first. Same policy: fail on single
// reads, drop-and-warn on lists.
const migrateVersionOrFail = (operation: string, doc: RawDoc) =>
  migrateDeckVersion(doc.data).pipe(
    Effect.mapError((cause) =>
      fail(`${operation}: migrate/decode failed for versions/${doc.id}`, cause),
    ),
  );

const migrateVersions = (operation: string, docs: readonly RawDoc[]) =>
  Effect.gen(function* () {
    const results = yield* Effect.all(
      docs.map((doc) =>
        migrateDeckVersion(doc.data).pipe(
          Effect.catchTag("DeckVersionMigrationError", (error) =>
            dropUndecodableDoc({
              collection: "versions",
              docId: doc.id,
              issue: error.message,
              operation,
            }),
          ),
        ),
      ),
      { concurrency: "unbounded" },
    );
    return results.filter((value): value is DeckVersion => value !== null);
  });

// A uid becomes a single Firestore path segment. Anything that would split
// into more segments (or none) could escape the `workspaces/{uid}` subtree.
export const isValidWorkspaceUid = (uid: string): boolean =>
  uid.length > 0 && !uid.includes("/");

/**
 * Store whose every operation fails: used when the uid cannot be trusted to
 * form a single path segment. Prefer `WorkspaceStoreLayer`, which rejects
 * such uids at construction.
 */
const rejectedStore = (uid: string): WorkspaceStoreService => {
  const rejected = Effect.fail(
    fail(`Invalid workspace uid: ${JSON.stringify(uid)} is not a single path segment`),
  );
  return {
    deleteDeck: () => rejected,
    deleteDeckVersion: () => rejected,
    deleteGame: () => rejected,
    getDeck: () => rejected,
    getDeckVersion: () => rejected,
    getGame: () => rejected,
    listDecks: rejected,
    listGames: rejected,
    listGamesForDeck: () => rejected,
    listVersionsForDeck: () => rejected,
    saveDeck: () => rejected,
    saveDeckVersion: () => rejected,
    saveGame: () => rejected,
  };
};

/** `workspaces/{uid}/{name}/{id}`; documents are the domain objects as-is. */
export const workspaceDocRef = (db: Firestore, uid: string, name: Subcollection, id: string) =>
  db.collection(WORKSPACES).doc(uid).collection(name).doc(id);

export function makeFirestoreWorkspaceStore(
  db: Firestore,
  uid: string,
): WorkspaceStoreService {
  if (!isValidWorkspaceUid(uid)) return rejectedStore(uid);

  const col = (name: Subcollection) =>
    db.collection(WORKSPACES).doc(uid).collection(name);
  const ref = (name: Subcollection, id: string) => workspaceDocRef(db, uid, name, id);
  const span = (op: string, id?: string) =>
    Effect.withSpan(`db.workspace.${op}`, { attributes: id === undefined ? {} : { "db.workspace.id": id } });

  const deleteIn = (name: Subcollection, id: string, operation: string) =>
    wrap(() => ref(name, id).delete(), `${operation} failed`).pipe(Effect.asVoid);

  const getRaw = (name: Subcollection, id: string, operation: string) =>
    wrap(() => ref(name, id).get(), `${operation} failed`).pipe(
      Effect.map((snap) =>
        snap.exists ? Option.some<RawDoc>({ data: snap.data(), id: snap.id }) : Option.none<RawDoc>(),
      ),
    );

  const listRaw = (name: Subcollection, deckId: null | string, operation: string) =>
    wrap(
      () => (deckId === null ? col(name) : col(name).where("deckId", "==", deckId)).get(),
      `${operation} failed`,
    ).pipe(
      Effect.map((snap): readonly RawDoc[] =>
        snap.docs.map((doc) => ({ data: doc.data(), id: doc.id })),
      ),
    );

  const saveIn = (name: Subcollection, id: string, data: Deck | DeckVersion | Game, operation: string) =>
    wrap(() => ref(name, id).set(data), `${operation} failed`).pipe(Effect.asVoid);

  return {
    deleteDeck: (id) => deleteIn("decks", id, "deleteDeck").pipe(span("deleteDeck", id)),
    deleteDeckVersion: (id) =>
      deleteIn("versions", id, "deleteDeckVersion").pipe(span("deleteDeckVersion", id)),
    deleteGame: (id) => deleteIn("games", id, "deleteGame").pipe(span("deleteGame", id)),

    getDeck: (id) =>
      Effect.gen(function* () {
        const raw = yield* getRaw("decks", id, "getDeck");
        if (Option.isNone(raw)) return Option.none<Deck>();
        const deck = yield* decodeDeckOrFail({
          collection: "decks",
          docId: raw.value.id,
          operation: "getDeck",
          raw: raw.value.data,
        }).pipe(Effect.mapError((cause) => fail(cause.toString(), cause)));
        return Option.some(deck);
      }).pipe(span("getDeck", id)),

    getDeckVersion: (id) =>
      Effect.gen(function* () {
        const raw = yield* getRaw("versions", id, "getDeckVersion");
        if (Option.isNone(raw)) return Option.none<DeckVersion>();
        return Option.some(yield* migrateVersionOrFail("getDeckVersion", raw.value));
      }).pipe(span("getDeckVersion", id)),

    getGame: (id) =>
      Effect.gen(function* () {
        const raw = yield* getRaw("games", id, "getGame");
        if (Option.isNone(raw)) return Option.none<Game>();
        const game = yield* decodeGameOrFail({
          collection: "games",
          docId: raw.value.id,
          operation: "getGame",
          raw: raw.value.data,
        }).pipe(Effect.mapError((cause) => fail(cause.toString(), cause)));
        return Option.some(game);
      }).pipe(span("getGame", id)),

    listDecks: Effect.gen(function* () {
      const docs = yield* listRaw("decks", null, "listDecks");
      const decks = yield* decodeDecks({ collection: "decks", docs, operation: "listDecks" });
      return [...decks].sort((a, b) => b.updatedAt - a.updatedAt);
    }).pipe(span("listDecks")),

    listGames: Effect.gen(function* () {
      const docs = yield* listRaw("games", null, "listGames");
      const games = yield* decodeGames({ collection: "games", docs, operation: "listGames" });
      return { games: [...games].sort((a, b) => b.createdAt - a.createdAt), undecodable: docs.length - games.length };
    }).pipe(span("listGames")),

    listGamesForDeck: (deckId) =>
      Effect.gen(function* () {
        const docs = yield* listRaw("games", deckId, "listGamesForDeck");
        const games = yield* decodeGames({ collection: "games", docs, operation: "listGamesForDeck" });
        return [...games].sort((a, b) => b.createdAt - a.createdAt);
      }).pipe(span("listGamesForDeck", deckId)),

    listVersionsForDeck: (deckId) =>
      Effect.gen(function* () {
        const docs = yield* listRaw("versions", deckId, "listVersionsForDeck");
        const versions = yield* migrateVersions("listVersionsForDeck", docs);
        return [...versions].sort((a, b) => a.createdAt - b.createdAt);
      }).pipe(span("listVersionsForDeck", deckId)),

    saveDeck: (deck) => saveIn("decks", deck.id, deck, "saveDeck").pipe(span("saveDeck", deck.id)),
    saveDeckVersion: (version) =>
      saveIn("versions", version.id, version, "saveDeckVersion").pipe(span("saveDeckVersion", version.id)),
    saveGame: (game) => saveIn("games", game.id, game, "saveGame").pipe(span("saveGame", game.id)),
  };
}

/**
 * Request-scoped Layer: build one per request from the verified uid and
 * provide it at the loader/action boundary. Never share across requests.
 * Fails layer construction with `WorkspaceStoreError` on an invalid uid.
 */
export const WorkspaceStoreLayer = (uid: string) =>
  Layer.effect(
    WorkspaceStore,
    Effect.gen(function* () {
      if (!isValidWorkspaceUid(uid)) {
        return yield* Effect.fail(
          fail(`Invalid workspace uid: ${JSON.stringify(uid)} is not a single path segment`),
        );
      }
      const { db } = yield* FirestoreClient;
      return makeFirestoreWorkspaceStore(db, uid);
    }),
  );

export const WorkspaceStoreLive = (uid: string) =>
  WorkspaceStoreLayer(uid).pipe(Layer.provide(FirestoreClientLive));
