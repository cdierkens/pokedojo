import type { Game, SyncedLog } from "@pokedojo/types";

import { Context, Data, type Effect, type Option } from "effect";

/**
 * Uid-bound store for Synced logs (`workspaces/{uid}/syncedLogs/{logKey}`).
 * Implementations live outside `packages/logic`; `create` is the idempotency
 * point and must be atomic ("exists" when the key is already stored).
 * `assign` and `dismiss` must check `pending` and write atomically.
 */

/** `deck-missing`: the Game's deck is gone, so nothing was written. */
export type SyncedLogAssignResult = "assigned" | "deck-missing" | "not-pending";

export type SyncedLogCreateResult = "created" | "exists";

export type SyncedLogDismissResult = "dismissed" | "not-pending";

export interface SyncedLogStoreService {
  /** Writes `game` and sets the log `assigned` (with `rawLog: null`) only while it is pending and `game.deckId` exists. */
  readonly assign: (logKey: string, game: Game) => Effect.Effect<SyncedLogAssignResult, SyncedLogStoreError>;
  readonly countPending: Effect.Effect<number, SyncedLogStoreError>;
  readonly create: (log: SyncedLog) => Effect.Effect<SyncedLogCreateResult, SyncedLogStoreError>;
  /** Sets the log `dismissed` (with `rawLog: null`) only while it is pending. */
  readonly dismiss: (logKey: string) => Effect.Effect<SyncedLogDismissResult, SyncedLogStoreError>;
  readonly findByGameId: (gameId: string) => Effect.Effect<Option.Option<SyncedLog>, SyncedLogStoreError>;
  readonly get: (logKey: string) => Effect.Effect<Option.Option<SyncedLog>, SyncedLogStoreError>;
  /** Pending logs, newest `savedAt` first. */
  readonly listPending: Effect.Effect<readonly SyncedLog[], SyncedLogStoreError>;
  readonly save: (log: SyncedLog) => Effect.Effect<void, SyncedLogStoreError>;
}

export class SyncedLogStore extends Context.Tag("SyncedLogStore")<SyncedLogStore, SyncedLogStoreService>() {}

export class SyncedLogStoreError extends Data.TaggedError("SyncedLogStoreError")<{
  readonly cause?: unknown;
  readonly message: string;
}> {}

/** Soft cap on pending Synced logs per uid; `countPending` is not transactional. */
export const MAX_PENDING_SYNCED_LOGS = 500;
