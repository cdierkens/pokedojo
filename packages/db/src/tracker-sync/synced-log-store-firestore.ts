/**
 * Server-side `SyncedLogStore` backed by the admin Firestore client.
 *
 * Documents live at `workspaces/{uid}/syncedLogs/{logKey}`. The adapter is
 * bound to one uid at construction, like `WorkspaceStore`, so a store for one
 * user cannot address another user's subtree. `create` is the idempotency
 * point: Firestore `create()` fails with ALREADY_EXISTS, mapped to "exists".
 */
import type { Firestore } from "@google-cloud/firestore";
import type { SyncedLogCreateResult, SyncedLogStoreService } from "@pokedojo/logic";
import type { SyncedLog } from "@pokedojo/types";

import { SyncedLogStore, SyncedLogStoreError } from "@pokedojo/logic";
import { SyncedLogSchema } from "@pokedojo/types";
import { Data, Effect, Layer, Option } from "effect";

import { decodeFirestoreDocOrFail } from "../decode.js";
import { FirestoreClient, FirestoreClientLive } from "../firestore-client.js";
import { isValidWorkspaceUid } from "../workspace/workspace-store-firestore.js";

const WORKSPACES = "workspaces";
const SYNCED_LOGS = "syncedLogs";
const ALREADY_EXISTS = 6;

const decodeSyncedLogOrFail = decodeFirestoreDocOrFail(SyncedLogSchema);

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
    findByGameId: () => rejected,
    get: () => rejected,
    listPending: rejected,
    save: () => rejected,
  };
};

export function makeFirestoreSyncedLogStore(db: Firestore, uid: string): SyncedLogStoreService {
  if (!isValidWorkspaceUid(uid)) return rejectedStore(uid);

  const col = db.collection(WORKSPACES).doc(uid).collection(SYNCED_LOGS);
  const span = (op: string, id?: string) =>
    Effect.withSpan(`db.syncedLog.${op}`, { attributes: id === undefined ? {} : { "db.syncedLog.id": id } });

  const notYet = Effect.fail(fail("not implemented"));

  return {
    assign: () => notYet,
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

    findByGameId: () => notYet,

    get: (logKey) =>
      Effect.gen(function* () {
        const snap = yield* wrap(() => col.doc(logKey).get(), "get failed");
        if (!snap.exists) return Option.none<SyncedLog>();
        const log = yield* decodeSyncedLogOrFail({
          collection: SYNCED_LOGS,
          docId: snap.id,
          operation: "get",
          raw: snap.data(),
        }).pipe(Effect.mapError((cause) => fail(cause.toString(), cause)));
        return Option.some(log);
      }).pipe(span("get", logKey)),

    listPending: notYet,
    save: () => notYet,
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
