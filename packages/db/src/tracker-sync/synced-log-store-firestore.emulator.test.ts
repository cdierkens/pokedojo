/**
 * Integration test: the Firestore SyncedLogStore writes under
 * `workspaces/{uid}/syncedLogs/{logKey}`, creates exactly once under
 * concurrent posts, counts only pending logs and never crosses uids.
 *
 * Requires FIRESTORE_EMULATOR_HOST (see scripts/with-firebase-emulators.sh).
 * Run via `pnpm test:integration`.
 */
import type { SyncedLog } from "@pokedojo/types";

import { SyncedLogStore } from "@pokedojo/logic";
import { Effect, Layer, Option } from "effect";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import { FirestoreClient } from "../firestore-client.js";
import { getDb } from "../firestore.js";
import { makeFirestoreSyncedLogStore, SyncedLogStoreLayer } from "./synced-log-store-firestore.js";

const hasEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const describeEmulator = hasEmulator ? describe : describe.skip;

const db = getDb();
const suffix = randomUUID().slice(0, 8);
const uidFor = (name: string) => `${name}-${suffix}`;

const sampleLog = (id: string, status: SyncedLog["status"] = "pending"): SyncedLog => ({
  appVersion: "1.4.0",
  gameId: null,
  id,
  origin: "tracker",
  parseError: null,
  playerName: "cdierkens",
  preview: {
    localPlayerName: "cdierkens",
    opponentArchetypeDetected: null,
    opponentName: "Kingofslowbros",
    players: ["cdierkens", "Kingofslowbros"],
    winner: "opponent",
  },
  rawLog: "Setup\n",
  receivedAt: 2_000,
  savedAt: 1_000,
  status,
  tokenId: "token-1",
});

describeEmulator("Firestore SyncedLogStore (emulator)", () => {
  it("creates exactly once when the same log is posted concurrently", async () => {
    const store = makeFirestoreSyncedLogStore(db, uidFor("race"));
    const results = await Effect.runPromise(
      Effect.all(
        Array.from({ length: 5 }, () => store.create(sampleLog("race-key"))),
        { concurrency: "unbounded" },
      ),
    );
    expect(results.filter((result) => result === "created")).toHaveLength(1);
    expect(results.filter((result) => result === "exists")).toHaveLength(4);
  });

  it("round-trips a log under the workspace path and returns none for a missing key", async () => {
    const uid = uidFor("roundtrip");
    const store = makeFirestoreSyncedLogStore(db, uid);
    await Effect.runPromise(store.create(sampleLog("k1")));
    const loaded = await Effect.runPromise(store.get("k1"));
    expect(Option.getOrNull(loaded)).toEqual(sampleLog("k1"));
    const raw = await db.collection("workspaces").doc(uid).collection("syncedLogs").doc("k1").get();
    expect(raw.exists).toBe(true);
    expect(Option.isNone(await Effect.runPromise(store.get("missing")))).toBe(true);
  });

  it("counts only pending logs", async () => {
    const store = makeFirestoreSyncedLogStore(db, uidFor("count"));
    await Effect.runPromise(store.create(sampleLog("p1")));
    await Effect.runPromise(store.create(sampleLog("p2")));
    await Effect.runPromise(store.create(sampleLog("d1", "dismissed")));
    expect(await Effect.runPromise(store.countPending)).toBe(2);
  });

  it("never reads another uid's logs", async () => {
    await Effect.runPromise(makeFirestoreSyncedLogStore(db, uidFor("owner")).create(sampleLog("private")));
    const stranger = makeFirestoreSyncedLogStore(db, uidFor("stranger"));
    expect(Option.isNone(await Effect.runPromise(stranger.get("private")))).toBe(true);
    expect(await Effect.runPromise(stranger.countPending)).toBe(0);
  });

  it("fails every operation for a uid that is not a single path segment", async () => {
    const store = makeFirestoreSyncedLogStore(db, "a/b");
    const write = await Effect.runPromise(Effect.either(store.create(sampleLog("x"))));
    expect(write).toMatchObject({ _tag: "Left", left: { _tag: "SyncedLogStoreError" } });
    const layer = SyncedLogStoreLayer("a/b").pipe(Layer.provide(Layer.succeed(FirestoreClient, { db })));
    const viaLayer = await Effect.runPromise(
      Effect.either(Effect.flatMap(SyncedLogStore, (store) => store.countPending).pipe(Effect.provide(layer))),
    );
    expect(viaLayer).toMatchObject({ _tag: "Left", left: { _tag: "SyncedLogStoreError" } });
  });
});
