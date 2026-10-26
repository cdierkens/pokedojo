/**
 * Server-side `SyncedLogStore` backed by the admin Firestore client.
 *
 * Documents live at `workspaces/{uid}/syncedLogs/{logKey}`. The adapter is
 * bound to one uid at construction, like `WorkspaceStore`, so a store for one
 * user cannot address another user's subtree. `create` is the idempotency
 * point: Firestore `create()` fails with ALREADY_EXISTS, mapped to "exists".
 * `assign` and `dismiss` re-check `pending` inside a transaction; `assign`
 * also re-checks the Game's deck there. `pasteAssign` reads the record, the
 * deck and the linked Game (with its deck) in one transaction;
 * `recordExistingGame` and `importAssign` do the same, so neither lets a Game
 * whose deck is gone claim the record. A linked Game whose deck is gone counts
 * as gone. `dismissAssigned` re-checks the record's
 * `gameId` in a transaction, so it can't undo a paste that re-pointed it.
 */
import type { Firestore, Transaction } from "@google-cloud/firestore";
import type {
  SyncedLogAssignResult,
  SyncedLogCreateResult,
  SyncedLogDismissAssignedResult,
  SyncedLogDismissResult,
  SyncedLogImportResult,
  SyncedLogPasteResult,
  SyncedLogRecordResult,
  SyncedLogStoreService,
} from "@pokedojo/logic";
import type { SyncedLog } from "@pokedojo/types";

import { pastedSyncedLog, SyncedLogStore, SyncedLogStoreError } from "@pokedojo/logic";
import { SyncedLogSchema } from "@pokedojo/types";
import { Data, Effect, Layer, Option } from "effect";

import { decodeFirestoreDocOrFail, decodeFirestoreDocs } from "../decode.js";
import { FirestoreClient, FirestoreClientLive } from "../firestore-client.js";
import { isValidWorkspaceUid, workspaceDocRef } from "../workspace/workspace-store-firestore.js";

const WORKSPACES = "workspaces";
const SYNCED_LOGS = "syncedLogs";
const ALREADY_EXISTS = 6;

const decodeSyncedLogOrFail = decodeFirestoreDocOrFail(SyncedLogSchema);
const decodeSyncedLogs = decodeFirestoreDocs(SyncedLogSchema);

const fail = (message: string, cause?: unknown) => new SyncedLogStoreError({ cause, message });

const wrap = <A>(run: () => Promise<A>, message: string) =>
  Effect.tryPromise({ catch: (cause) => fail(message, cause), try: run });

const invalidUid = (uid: string) =>
  fail(`Invalid workspace uid: ${JSON.stringify(uid)} is not a single path segment`);

/** Internal signal: the doc already exists. Never escapes `create`. */
class SyncedLogExistsError extends Data.TaggedError("SyncedLogExistsError")<{
  readonly id: string;
}> {}

const isAlreadyExists = (cause: unknown): boolean =>
  typeof cause === "object" && cause !== null && "code" in cause && cause.code === ALREADY_EXISTS;

const rejectedStore = (uid: string): SyncedLogStoreService => {
  const rejected = Effect.fail(invalidUid(uid));
  return {
    assign: () => rejected,
    countPending: rejected,
    create: () => rejected,
    dismiss: () => rejected,
    dismissAssigned: () => rejected,
    findByGameId: () => rejected,
    get: () => rejected,
    importAssign: () => rejected,
    listPending: rejected,
    pasteAssign: () => rejected,
    recordExistingGame: () => rejected,
    save: () => rejected,
  };
};

export function makeFirestoreSyncedLogStore(db: Firestore, uid: string): SyncedLogStoreService {
  if (!isValidWorkspaceUid(uid)) return rejectedStore(uid);

  const col = db.collection(WORKSPACES).doc(uid).collection(SYNCED_LOGS);
  const span = (op: string, id?: string) =>
    Effect.withSpan(`db.syncedLog.${op}`, { attributes: id === undefined ? {} : { "db.syncedLog.id": id } });

  // A Game whose deck is gone counts as gone: it is unreachable, so its log may be filed again.
  const linkedGameLive = async (tx: Transaction, gameId: string): Promise<boolean> => {
    const linked = await tx.get(workspaceDocRef(db, uid, "games", gameId));
    const deckId: unknown = linked.get("deckId");
    if (!linked.exists || typeof deckId !== "string") return false;
    return (await tx.get(workspaceDocRef(db, uid, "decks", deckId))).exists;
  };

  const decodeOne = (operation: string, id: string, raw: unknown) =>
    decodeSyncedLogOrFail({ collection: SYNCED_LOGS, docId: id, operation, raw }).pipe(
      Effect.mapError((cause) => fail(cause.toString(), cause)),
    );

  return {
    assign: (logKey, game) =>
      wrap(
        () =>
          db.runTransaction(async (tx) => {
            const ref = col.doc(logKey);
            const [snap, deck] = await tx.getAll(ref, workspaceDocRef(db, uid, "decks", game.deckId));
            if (snap?.exists !== true) return "not-pending" satisfies SyncedLogAssignResult;
            // Only the status gates the write; the record is not otherwise read.
            if (snap.get("status") !== "pending") return "not-pending" satisfies SyncedLogAssignResult;
            // The deck read joins the transaction, so a concurrent deleteDeck cannot orphan this Game.
            if (deck?.exists !== true) return "deck-missing" satisfies SyncedLogAssignResult;
            tx.set(workspaceDocRef(db, uid, "games", game.id), game);
            tx.update(ref, { gameId: game.id, rawLog: null, status: "assigned" });
            return "assigned" satisfies SyncedLogAssignResult;
          }),
        "assign failed",
      ).pipe(span("assign", logKey)),

    countPending: wrap(() => col.where("status", "==", "pending").count().get(), "countPending failed").pipe(
      Effect.map((snapshot) => snapshot.data().count),
      span("countPending"),
    ),

    create: (log) =>
      Effect.tryPromise({
        catch: (cause) => (isAlreadyExists(cause) ? new SyncedLogExistsError({ id: log.id }) : fail("create failed", cause)),
        try: () => col.doc(log.id).create(log),
      }).pipe(
        Effect.as<SyncedLogCreateResult>("created"),
        Effect.catchTag("SyncedLogExistsError", () => Effect.succeed<SyncedLogCreateResult>("exists")),
        span("create", log.id),
      ),

    dismiss: (logKey) =>
      wrap(
        () =>
          db.runTransaction(async (tx) => {
            const ref = col.doc(logKey);
            const snap = await tx.get(ref);
            if (!snap.exists || snap.get("status") !== "pending") return "not-pending" satisfies SyncedLogDismissResult;
            tx.update(ref, { deckHint: null, rawLog: null, status: "dismissed" });
            return "dismissed" satisfies SyncedLogDismissResult;
          }),
        "dismiss failed",
      ).pipe(span("dismiss", logKey)),

    dismissAssigned: (logKey, gameId) =>
      wrap(
        () =>
          db.runTransaction(async (tx) => {
            const ref = col.doc(logKey);
            const snap = await tx.get(ref);
            if (snap.get("status") !== "assigned" || snap.get("gameId") !== gameId) {
              return "not-assigned" satisfies SyncedLogDismissAssignedResult;
            }
            tx.update(ref, { deckHint: null, gameId: null, rawLog: null, status: "dismissed" });
            return "dismissed" satisfies SyncedLogDismissAssignedResult;
          }),
        "dismissAssigned failed",
      ).pipe(span("dismissAssigned", logKey)),

    findByGameId: (gameId) =>
      Effect.gen(function* () {
        const snap = yield* wrap(() => col.where("gameId", "==", gameId).limit(1).get(), "findByGameId failed");
        const doc = snap.docs[0];
        if (doc === undefined) return Option.none<SyncedLog>();
        return Option.some(yield* decodeOne("findByGameId", doc.id, doc.data()));
      }).pipe(span("findByGameId")),

    get: (logKey) =>
      Effect.gen(function* () {
        const snap = yield* wrap(() => col.doc(logKey).get(), "get failed");
        if (!snap.exists) return Option.none<SyncedLog>();
        return Option.some(yield* decodeOne("get", snap.id, snap.data()));
      }).pipe(span("get", logKey)),

    importAssign: (logKey, game) =>
      wrap(
        () =>
          db.runTransaction(async (tx) => {
            const ref = col.doc(logKey);
            const [snap, deck] = await tx.getAll(ref, workspaceDocRef(db, uid, "decks", game.deckId));
            const linkedGameId: unknown = snap?.get("status") === "assigned" ? snap.get("gameId") : null;
            if (typeof linkedGameId === "string" && linkedGameId !== game.id && (await linkedGameLive(tx, linkedGameId))) {
              return "duplicate" satisfies SyncedLogImportResult;
            }
            if (deck?.exists !== true) return "deck-missing" satisfies SyncedLogImportResult;
            tx.set(workspaceDocRef(db, uid, "games", game.id), game);
            if (linkedGameId !== game.id) {
              if (snap?.exists === true) tx.update(ref, { gameId: game.id, rawLog: null, status: "assigned" });
              else tx.set(ref, pastedSyncedLog(logKey, game, game.createdAt));
            }
            return "imported" satisfies SyncedLogImportResult;
          }),
        "importAssign failed",
      ).pipe(span("importAssign", logKey)),

    // Sorted in memory so the equality query needs no composite index.
    listPending: Effect.gen(function* () {
      const snap = yield* wrap(() => col.where("status", "==", "pending").get(), "listPending failed");
      const logs = yield* decodeSyncedLogs({
        collection: SYNCED_LOGS,
        docs: snap.docs.map((doc) => ({ data: doc.data(), id: doc.id })),
        operation: "listPending",
      });
      return [...logs].sort((a, b) => b.savedAt - a.savedAt);
    }).pipe(span("listPending")),

    pasteAssign: (logKey, game, meta) =>
      wrap(
        () =>
          db.runTransaction(async (tx) => {
            const ref = col.doc(logKey);
            const [snap, deck] = await tx.getAll(ref, workspaceDocRef(db, uid, "decks", game.deckId));
            const linkedGameId: unknown = snap?.get("status") === "assigned" ? snap.get("gameId") : null;
            if (typeof linkedGameId === "string" && (await linkedGameLive(tx, linkedGameId))) {
              return { _tag: "duplicate", gameId: linkedGameId } satisfies SyncedLogPasteResult;
            }
            if (deck?.exists !== true) return { _tag: "deck-missing" } satisfies SyncedLogPasteResult;
            tx.set(workspaceDocRef(db, uid, "games", game.id), game);
            if (snap?.exists === true) tx.update(ref, { gameId: game.id, rawLog: null, status: "assigned" });
            else tx.set(ref, pastedSyncedLog(logKey, game, meta.receivedAt));
            return { _tag: "assigned" } satisfies SyncedLogPasteResult;
          }),
        "pasteAssign failed",
      ).pipe(span("pasteAssign", logKey)),

    recordExistingGame: (logKey, game) =>
      wrap(
        () =>
          db.runTransaction(async (tx) => {
            const ref = col.doc(logKey);
            const [snap, deck] = await tx.getAll(ref, workspaceDocRef(db, uid, "decks", game.deckId));
            const linkedGameId: unknown = snap?.get("status") === "assigned" ? snap.get("gameId") : null;
            if (linkedGameId === game.id) return "skipped" satisfies SyncedLogRecordResult;
            if (typeof linkedGameId === "string" && (await linkedGameLive(tx, linkedGameId))) {
              return "duplicate" satisfies SyncedLogRecordResult;
            }
            if (deck?.exists !== true) return "deck-missing" satisfies SyncedLogRecordResult;
            if (snap?.exists === true) tx.update(ref, { gameId: game.id, rawLog: null, status: "assigned" });
            else tx.set(ref, pastedSyncedLog(logKey, game, game.createdAt));
            return "recorded" satisfies SyncedLogRecordResult;
          }),
        "recordExistingGame failed",
      ).pipe(span("recordExistingGame", logKey)),

    save: (log) => wrap(() => col.doc(log.id).set(log), "save failed").pipe(Effect.asVoid, span("save", log.id)),
  };
}

/**
 * Request-scoped Layer: build one per request from the uid the tracker token
 * resolved to. Fails construction with `SyncedLogStoreError` on an invalid uid.
 */
export const SyncedLogStoreLayer = (uid: string) =>
  Layer.effect(
    SyncedLogStore,
    Effect.gen(function* () {
      if (!isValidWorkspaceUid(uid)) return yield* Effect.fail(invalidUid(uid));
      const { db } = yield* FirestoreClient;
      return makeFirestoreSyncedLogStore(db, uid);
    }),
  );

export const SyncedLogStoreLive = (uid: string) => SyncedLogStoreLayer(uid).pipe(Layer.provide(FirestoreClientLive));
