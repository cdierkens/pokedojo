import type { SyncedLog } from "@pokedojo/types";

import { Context, Data, type Effect, type Option } from "effect";

/**
 * Uid-bound store for Synced logs (`workspaces/{uid}/syncedLogs/{logKey}`).
 * Implementations live outside `packages/logic`; `create` is the idempotency
 * point and must be atomic ("exists" when the key is already stored).
 */

export type SyncedLogCreateResult = "created" | "exists";

export interface SyncedLogStoreService {
  readonly countPending: Effect.Effect<number, SyncedLogStoreError>;
  readonly create: (log: SyncedLog) => Effect.Effect<SyncedLogCreateResult, SyncedLogStoreError>;
  readonly get: (logKey: string) => Effect.Effect<Option.Option<SyncedLog>, SyncedLogStoreError>;
}

export class SyncedLogStore extends Context.Tag("SyncedLogStore")<SyncedLogStore, SyncedLogStoreService>() {}

export class SyncedLogStoreError extends Data.TaggedError("SyncedLogStoreError")<{
  readonly cause?: unknown;
  readonly message: string;
}> {}

/** Soft cap on pending Synced logs per uid; `countPending` is not transactional. */
export const MAX_PENDING_SYNCED_LOGS = 500;
