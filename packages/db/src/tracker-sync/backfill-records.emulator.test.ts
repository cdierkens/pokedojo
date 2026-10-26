/**
 * Integration test: the backfill against Firestore stores. A Game whose deck
 * is gone is reported as orphaned and never takes the record; a record linked
 * to a newer live Game stays.
 *
 * Requires FIRESTORE_EMULATOR_HOST. Run via `pnpm test:integration`.
 */
import type { Game, SyncedLog } from "@pokedojo/types";

import { SyncedLogStore, WorkspaceDirectory, WorkspaceStore } from "@pokedojo/logic";
import { Effect, Layer, Option } from "effect";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import { getDb } from "../firestore.js";
import { makeFirestoreWorkspaceStore } from "../workspace/workspace-store-firestore.js";
import { backfillSyncedLogRecords } from "./backfill-records.js";
import { battleLogKey } from "./log-key.js";
import { makeFirestoreSyncedLogStore } from "./synced-log-store-firestore.js";

const hasEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const describeEmulator = hasEmulator ? describe : describe.skip;

const db = getDb();
const suffix = randomUUID().slice(0, 8);
const RAW_LOG = "Setup\nshared log\n";

const gameOf = (id: string, createdAt: number, deckId = "deck-1"): Game => ({
  createdAt,
  deckId,
  deckVersionId: "version-1",
  id,
  localPlayerName: "me",
  opponentArchetype: null,
  opponentArchetypeDetected: null,
  opponentName: "Opponent",
  rawLog: RAW_LOG,
  summary: {
    firstKnockoutBy: null,
    knockoutsByPlayer: { opponent: 0, self: 0 },
    prizesByPlayer: { opponent: 0, self: 0 },
    totalEntries: 0,
    turnCount: 0,
    winner: null,
  },
});

const workspace = (uid: string) => db.collection("workspaces").doc(uid);

const seed = async (uid: string, games: readonly Game[]) => {
  await workspace(uid).collection("decks").doc("deck-1").set({
    archetype: null,
    createdAt: 1_000,
    currentVersionId: "version-1",
    format: "TEF-30C",
    id: "deck-1",
    name: "Deck",
    notes: "",
    parentDeckId: null,
    ruleset: { id: "standard", label: "Standard" },
    updatedAt: 1_000,
  });
  for (const game of games) await workspace(uid).collection("games").doc(game.id).set(game);
};

const run = (uid: string, dryRun: boolean) =>
  Effect.runPromise(
    backfillSyncedLogRecords({
      dryRun,
      storesFor: (workspaceUid) =>
        Layer.merge(
          Layer.succeed(WorkspaceStore, makeFirestoreWorkspaceStore(db, workspaceUid)),
          Layer.succeed(SyncedLogStore, makeFirestoreSyncedLogStore(db, workspaceUid)),
        ),
      uid: Option.some(uid),
    }).pipe(Effect.provide(Layer.succeed(WorkspaceDirectory, { listUids: Effect.succeed([uid]) }))),
  );

const recordOf = async (uid: string) => {
  const snap = await workspace(uid).collection("syncedLogs").doc(battleLogKey(RAW_LOG)).get();
  const gameId: unknown = snap.get("gameId");
  return snap.exists ? { gameId } : null;
};

describeEmulator("backfillSyncedLogRecords (emulator)", () => {
  it("reports an oldest game whose deck is gone as orphaned and records the next live game", async () => {
    const uid = `backfill-orphan-${suffix}`;
    await seed(uid, [gameOf("a-old", 500, "deck-gone"), gameOf("z-new", 2_000)]);
    const dry = await run(uid, true);
    expect(await recordOf(uid)).toBeNull();
    const real = await run(uid, false);
    for (const report of [dry, real]) {
      expect(report).toMatchObject({ duplicates: 0, failed: 0, orphaned: 1, recorded: 1, scanned: 2 });
      expect(report.orphanedGames).toEqual([{ gameId: "a-old", uid }]);
    }
    expect(await recordOf(uid)).toEqual({ gameId: "z-new" });
  });

  it("keeps a record linked to a newer live game and reports the older game as a duplicate", async () => {
    const uid = `backfill-claim-${suffix}`;
    await seed(uid, [gameOf("a-old", 500), gameOf("z-new", 2_000)]);
    const claim: SyncedLog = {
      appVersion: null,
      deckHint: null,
      gameId: "z-new",
      id: battleLogKey(RAW_LOG),
      origin: "tracker",
      parseError: null,
      playerName: null,
      preview: null,
      rawLog: null,
      receivedAt: 1,
      savedAt: 1,
      status: "assigned",
      tokenId: null,
    };
    await workspace(uid).collection("syncedLogs").doc(claim.id).set(claim);
    for (const report of [await run(uid, true), await run(uid, false)]) {
      expect(report).toMatchObject({ duplicates: 1, orphaned: 0, recorded: 0, skipped: 1 });
      expect(report.duplicateGames).toEqual([{ gameId: "a-old", uid }]);
    }
    expect(await recordOf(uid)).toEqual({ gameId: "z-new" });
  });
});
