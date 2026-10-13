import type { SyncedLog } from "@pokedojo/types";

import { Effect, Layer, Option, Ref } from "effect";

import type { SyncedLogCreateResult, SyncedLogStoreService } from "./synced-log-store.js";

import { SyncedLogStore } from "./synced-log-store.js";

/** Pure in-memory `SyncedLogStore` for tests. Each run builds a fresh, empty store. */
export const makeInMemorySyncedLogStore: Effect.Effect<SyncedLogStoreService> = Effect.gen(function* () {
  const logsRef = yield* Ref.make(new Map<string, SyncedLog>());

  const service: SyncedLogStoreService = {
    countPending: Ref.get(logsRef).pipe(
      Effect.map((logs) => [...logs.values()].filter((log) => log.status === "pending").length),
    ),

    create: (log) =>
      Ref.modify(logsRef, (logs): readonly [SyncedLogCreateResult, Map<string, SyncedLog>] =>
        logs.has(log.id) ? ["exists", logs] : ["created", new Map(logs).set(log.id, log)],
      ),

    get: (logKey) => Ref.get(logsRef).pipe(Effect.map((logs) => Option.fromNullable(logs.get(logKey)))),
  };

  return service;
});

export const InMemorySyncedLogStoreLayer = Layer.effect(SyncedLogStore, makeInMemorySyncedLogStore);
