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

/** `not-assigned`: the record is missing, not assigned, or points at another Game. */
export type SyncedLogDismissAssignedResult = "dismissed" | "not-assigned";

export type SyncedLogDismissResult = "dismissed" | "not-pending";

/** `duplicate`: the log is assigned to another Game that exists; `deck-missing`: the Game's deck is gone. Neither writes. */
export type SyncedLogImportResult = "deck-missing" | "duplicate" | "imported";

/** What a paste needs beyond the Game to create a new record. */
export interface SyncedLogPasteMeta {
  readonly receivedAt: number;
}

/** `duplicate`: the log is already assigned to a Game that exists; nothing was written. */
export type SyncedLogPasteResult =
  | { readonly _tag: "assigned" }
  | { readonly _tag: "deck-missing" }
  | { readonly _tag: "duplicate"; readonly gameId: string };

/**
 * `skipped`: the record already points at this Game; `duplicate`: at another Game that exists;
 * `deck-missing`: this Game's deck is gone, so it can't claim the record. Only `recorded` writes.
 */
export type SyncedLogRecordResult = "deck-missing" | "duplicate" | "recorded" | "skipped";

export interface SyncedLogStoreService {
  /** Writes `game` and sets the log `assigned` (with `rawLog: null`) only while it is pending and `game.deckId` exists. */
  readonly assign: (logKey: string, game: Game) => Effect.Effect<SyncedLogAssignResult, SyncedLogStoreError>;
  readonly countPending: Effect.Effect<number, SyncedLogStoreError>;
  readonly create: (log: SyncedLog) => Effect.Effect<SyncedLogCreateResult, SyncedLogStoreError>;
  /** Sets the log `dismissed` (with `rawLog: null`) only while it is pending. */
  readonly dismiss: (logKey: string) => Effect.Effect<SyncedLogDismissResult, SyncedLogStoreError>;
  /**
   * Sets the record `dismissed` (with `gameId` and `rawLog` null) only while it is assigned to `gameId`,
   * atomically, so a paste that re-pointed it at a new Game is left alone.
   */
  readonly dismissAssigned: (
    logKey: string,
    gameId: string,
  ) => Effect.Effect<SyncedLogDismissAssignedResult, SyncedLogStoreError>;
  readonly findByGameId: (gameId: string) => Effect.Effect<Option.Option<SyncedLog>, SyncedLogStoreError>;
  readonly get: (logKey: string) => Effect.Effect<Option.Option<SyncedLog>, SyncedLogStoreError>;
  /**
   * Writes an imported `game` and points the record at it (creating a `paste` one if needed), atomically.
   * A record already on `game.id` re-writes the Game; one on another Game that exists is a `duplicate`.
   * A Game whose deck is gone is `deck-missing` and writes nothing.
   */
  readonly importAssign: (logKey: string, game: Game) => Effect.Effect<SyncedLogImportResult, SyncedLogStoreError>;
  /** Pending logs, newest `savedAt` first. */
  readonly listPending: Effect.Effect<readonly SyncedLog[], SyncedLogStoreError>;
  /**
   * Writes `game` and assigns the record (creating a `paste` one if needed), atomically.
   * An assigned record whose Game still exists is a `duplicate`; one whose Game is gone is re-pointed.
   */
  readonly pasteAssign: (
    logKey: string,
    game: Game,
    meta: SyncedLogPasteMeta,
  ) => Effect.Effect<SyncedLogPasteResult, SyncedLogStoreError>;
  /**
   * Points the record at an already-written `game` (creating a `paste` one if needed), atomically.
   * Writes no Game; leaves a record already assigned to this Game (`skipped`) or another that exists (`duplicate`).
   * A Game whose deck is gone is `deck-missing` and writes nothing.
   */
  readonly recordExistingGame: (logKey: string, game: Game) => Effect.Effect<SyncedLogRecordResult, SyncedLogStoreError>;
  readonly save: (log: SyncedLog) => Effect.Effect<void, SyncedLogStoreError>;
}

export class SyncedLogStore extends Context.Tag("SyncedLogStore")<SyncedLogStore, SyncedLogStoreService>() {}

export class SyncedLogStoreError extends Data.TaggedError("SyncedLogStoreError")<{
  readonly cause?: unknown;
  readonly message: string;
}> {}

/** Soft cap on pending Synced logs per uid; `countPending` is not transactional. */
export const MAX_PENDING_SYNCED_LOGS = 500;

/** A record born assigned to `game`; it never held a raw log or a preview. */
export const pastedSyncedLog = (logKey: string, game: Game, receivedAt: number): SyncedLog => ({
  appVersion: null,
  deckHint: null,
  gameId: game.id,
  id: logKey,
  origin: "paste",
  parseError: null,
  playerName: null,
  preview: null,
  rawLog: null,
  receivedAt,
  savedAt: game.createdAt,
  status: "assigned",
  tokenId: null,
});
