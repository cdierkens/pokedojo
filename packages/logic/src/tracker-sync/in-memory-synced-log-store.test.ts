import type { SyncedLog } from "@pokedojo/types";

import { Effect, Option } from "effect";
import { describe, expect, it } from "vitest";

import { makeInMemorySyncedLogStore } from "./in-memory-synced-log-store.js";
import { MAX_PENDING_SYNCED_LOGS } from "./synced-log-store.js";

const sampleLog = (id: string, status: SyncedLog["status"] = "pending"): SyncedLog => ({
  appVersion: "1.4.0",
  gameId: null,
  id,
  origin: "tracker",
  parseError: null,
  playerName: "cdierkens",
  preview: null,
  rawLog: "Setup\n",
  receivedAt: 2_000,
  savedAt: 1_000,
  status,
  tokenId: "token-1",
});

describe("InMemorySyncedLogStore", () => {
  it("creates once and reports exists on the second create", async () => {
    const store = await Effect.runPromise(makeInMemorySyncedLogStore);
    expect(await Effect.runPromise(store.create(sampleLog("k1")))).toBe("created");
    expect(await Effect.runPromise(store.create({ ...sampleLog("k1"), playerName: "other" }))).toBe("exists");
    const stored = await Effect.runPromise(store.get("k1"));
    expect(Option.getOrNull(stored)?.playerName).toBe("cdierkens");
  });

  it("returns none for an unknown key", async () => {
    const store = await Effect.runPromise(makeInMemorySyncedLogStore);
    expect(Option.isNone(await Effect.runPromise(store.get("missing")))).toBe(true);
  });

  it("counts only pending logs", async () => {
    const store = await Effect.runPromise(makeInMemorySyncedLogStore);
    await Effect.runPromise(store.create(sampleLog("p1")));
    await Effect.runPromise(store.create(sampleLog("p2")));
    await Effect.runPromise(store.create(sampleLog("d1", "dismissed")));
    await Effect.runPromise(store.create(sampleLog("a1", "assigned")));
    expect(await Effect.runPromise(store.countPending)).toBe(2);
  });

  it("builds an independent store per run", async () => {
    const first = await Effect.runPromise(makeInMemorySyncedLogStore);
    const second = await Effect.runPromise(makeInMemorySyncedLogStore);
    await Effect.runPromise(first.create(sampleLog("k1")));
    expect(Option.isNone(await Effect.runPromise(second.get("k1")))).toBe(true);
  });

  it("caps the Inbox at 500 pending logs", () => {
    expect(MAX_PENDING_SYNCED_LOGS).toBe(500);
  });
});
