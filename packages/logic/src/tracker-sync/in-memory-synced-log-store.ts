import type { Game, SyncedLog } from "@pokedojo/types";

import { Effect, Layer, Option, Ref } from "effect";

import type { WorkspaceStoreError } from "../workshop/workspace-store.js";
import type {
  SyncedLogAssignResult,
  SyncedLogCreateResult,
  SyncedLogDismissAssignedResult,
  SyncedLogDismissResult,
  SyncedLogImportResult,
  SyncedLogPasteResult,
  SyncedLogRecordResult,
  SyncedLogStoreService,
} from "./synced-log-store.js";

import { WorkspaceStore } from "../workshop/workspace-store.js";
import { pastedSyncedLog, SyncedLogStore, SyncedLogStoreError } from "./synced-log-store.js";

/** Whether a Game on this deck may be written or recorded; the Layer asks the WorkspaceStore. */
export type InMemoryDeckCheck = (deckId: string) => Effect.Effect<boolean, WorkspaceStoreError>;

/** Whether a Game still exists with its deck; `pasteAssign` re-points a record whose Game (or its deck) is gone. */
export type InMemoryGameCheck = (gameId: string) => Effect.Effect<boolean, WorkspaceStoreError>;

/** Where `assign` writes the Game; the Layer points it at the WorkspaceStore. */
export type InMemoryGameSink = (game: Game) => Effect.Effect<void, WorkspaceStoreError>;

/** Pure in-memory `SyncedLogStore` for tests. Each run builds a fresh, empty store. */
export const makeInMemorySyncedLogStore = (
  saveGame: InMemoryGameSink,
  deckExists: InMemoryDeckCheck = () => Effect.succeed(true),
  gameExists: InMemoryGameCheck = () => Effect.succeed(true),
): Effect.Effect<SyncedLogStoreService> =>
  Effect.gen(function* () {
    const logsRef = yield* Ref.make(new Map<string, SyncedLog>());
    // Every write takes the lock, like Firestore serialising writes against a transaction.
    const writeLock = yield* Effect.makeSemaphore(1);
    const values = Ref.get(logsRef).pipe(Effect.map((logs) => [...logs.values()]));
    const put = (log: SyncedLog) => Ref.update(logsRef, (logs) => new Map(logs).set(log.id, log));
    const lift =
      (message: string) =>
      <A>(effect: Effect.Effect<A, WorkspaceStoreError>) =>
        Effect.mapError(effect, (cause) => new SyncedLogStoreError({ cause, message }));
    const get = (logKey: string) => Ref.get(logsRef).pipe(Effect.map((logs) => Option.fromNullable(logs.get(logKey))));

    const service: SyncedLogStoreService = {
      assign: (logKey, game) =>
        writeLock.withPermits(1)(
          Effect.gen(function* () {
            const current = yield* get(logKey);
            if (Option.isNone(current) || current.value.status !== "pending") {
              return "not-pending" satisfies SyncedLogAssignResult;
            }
            const hasDeck = yield* deckExists(game.deckId).pipe(
              Effect.mapError((cause) => new SyncedLogStoreError({ cause, message: "assign: deck read failed" })),
            );
            if (!hasDeck) return "deck-missing" satisfies SyncedLogAssignResult;
            yield* saveGame(game).pipe(
              Effect.mapError((cause) => new SyncedLogStoreError({ cause, message: "assign: game write failed" })),
            );
            yield* put({ ...current.value, gameId: game.id, rawLog: null, status: "assigned" });
            return "assigned" satisfies SyncedLogAssignResult;
          }),
        ),

      countPending: values.pipe(Effect.map((logs) => logs.filter((log) => log.status === "pending").length)),

      create: (log) =>
        writeLock.withPermits(1)(
          Ref.modify(logsRef, (logs): readonly [SyncedLogCreateResult, Map<string, SyncedLog>] =>
            logs.has(log.id) ? ["exists", logs] : ["created", new Map(logs).set(log.id, log)],
          ),
        ),

      dismiss: (logKey) =>
        writeLock.withPermits(1)(
          Effect.gen(function* () {
            const current = yield* get(logKey);
            if (Option.isNone(current) || current.value.status !== "pending") {
              return "not-pending" satisfies SyncedLogDismissResult;
            }
            yield* put({ ...current.value, deckHint: null, rawLog: null, status: "dismissed" });
            return "dismissed" satisfies SyncedLogDismissResult;
          }),
        ),

      dismissAssigned: (logKey, gameId) =>
        writeLock.withPermits(1)(
          Effect.gen(function* () {
            const current = yield* get(logKey);
            if (Option.isNone(current) || current.value.status !== "assigned" || current.value.gameId !== gameId) {
              return "not-assigned" satisfies SyncedLogDismissAssignedResult;
            }
            yield* put({ ...current.value, deckHint: null, gameId: null, rawLog: null, status: "dismissed" });
            return "dismissed" satisfies SyncedLogDismissAssignedResult;
          }),
        ),

      findByGameId: (gameId) =>
        values.pipe(Effect.map((logs) => Option.fromNullable(logs.find((log) => log.gameId === gameId)))),

      get,

      importAssign: (logKey, game) =>
        writeLock.withPermits(1)(
          Effect.gen(function* () {
            const current = Option.getOrNull(yield* get(logKey));
            const linkedGameId = current?.status === "assigned" ? current.gameId : null;
            if (
              linkedGameId !== null &&
              linkedGameId !== game.id &&
              (yield* lift("importAssign: game read failed")(gameExists(linkedGameId)))
            ) {
              return "duplicate" satisfies SyncedLogImportResult;
            }
            if (!(yield* lift("importAssign: deck read failed")(deckExists(game.deckId)))) {
              return "deck-missing" satisfies SyncedLogImportResult;
            }
            yield* lift("importAssign: game write failed")(saveGame(game));
            if (linkedGameId !== game.id) {
              yield* put(
                current === null
                  ? pastedSyncedLog(logKey, game, game.createdAt)
                  : { ...current, gameId: game.id, rawLog: null, status: "assigned" },
              );
            }
            return "imported" satisfies SyncedLogImportResult;
          }),
        ),

      listPending: values.pipe(
        Effect.map((logs) => logs.filter((log) => log.status === "pending").sort((a, b) => b.savedAt - a.savedAt)),
      ),

      pasteAssign: (logKey, game, meta) =>
        writeLock.withPermits(1)(
          Effect.gen(function* () {
            const current = Option.getOrNull(yield* get(logKey));
            const linkedGameId = current?.status === "assigned" ? current.gameId : null;
            if (linkedGameId !== null && (yield* lift("pasteAssign: game read failed")(gameExists(linkedGameId)))) {
              return { _tag: "duplicate", gameId: linkedGameId } satisfies SyncedLogPasteResult;
            }
            if (!(yield* lift("pasteAssign: deck read failed")(deckExists(game.deckId)))) {
              return { _tag: "deck-missing" } satisfies SyncedLogPasteResult;
            }
            yield* lift("pasteAssign: game write failed")(saveGame(game));
            yield* put(
              current === null
                ? pastedSyncedLog(logKey, game, meta.receivedAt)
                : { ...current, gameId: game.id, rawLog: null, status: "assigned" },
            );
            return { _tag: "assigned" } satisfies SyncedLogPasteResult;
          }),
        ),

      recordExistingGame: (logKey, game) =>
        writeLock.withPermits(1)(
          Effect.gen(function* () {
            const current = Option.getOrNull(yield* get(logKey));
            const linkedGameId = current?.status === "assigned" ? current.gameId : null;
            if (linkedGameId === game.id) return "skipped" satisfies SyncedLogRecordResult;
            if (linkedGameId !== null && (yield* lift("recordExistingGame: game read failed")(gameExists(linkedGameId)))) {
              return "duplicate" satisfies SyncedLogRecordResult;
            }
            if (!(yield* lift("recordExistingGame: deck read failed")(deckExists(game.deckId)))) {
              return "deck-missing" satisfies SyncedLogRecordResult;
            }
            yield* put(
              current === null
                ? pastedSyncedLog(logKey, game, game.createdAt)
                : { ...current, gameId: game.id, rawLog: null, status: "assigned" },
            );
            return "recorded" satisfies SyncedLogRecordResult;
          }),
        ),

      save: (log) => writeLock.withPermits(1)(put(log)),
    };

    return service;
  });

export const InMemorySyncedLogStoreLayer = Layer.effect(
  SyncedLogStore,
  Effect.flatMap(WorkspaceStore, (workspace) =>
    makeInMemorySyncedLogStore(
      workspace.saveGame,
      (deckId) => Effect.map(workspace.getDeck(deckId), Option.isSome),
      (gameId) =>
        Effect.flatMap(workspace.getGame(gameId), (game) =>
          Option.isNone(game) ? Effect.succeed(false) : Effect.map(workspace.getDeck(game.value.deckId), Option.isSome),
        ),
    ),
  ),
);
