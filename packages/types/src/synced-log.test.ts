import { Schema as S } from "effect";
import { describe, expect, it } from "vitest";

import { SyncedLogPreviewSchema, SyncedLogSchema } from "./synced-log.js";

const preview = {
  localPlayerName: "cdierkens",
  opponentArchetypeDetected: "Mega Greninja ex",
  opponentName: "Kingofslowbros",
  players: ["cdierkens", "Kingofslowbros"],
  winner: "opponent",
};

const log = {
  appVersion: "1.4.0",
  gameId: null,
  id: "a".repeat(64),
  origin: "tracker",
  parseError: null,
  playerName: "cdierkens",
  preview,
  rawLog: "Setup\n",
  receivedAt: 1_760_000_000_000,
  savedAt: 1_759_999_000_000,
  status: "pending",
  tokenId: "b".repeat(64),
};

describe("SyncedLogSchema", () => {
  it("round-trips a pending tracker log", () => {
    expect(S.decodeUnknownSync(SyncedLogSchema)(log)).toEqual(log);
  });

  it("accepts an unreadable log with a null preview and a parse error", () => {
    const unreadable = { ...log, parseError: "line 2: nope", preview: null };
    expect(S.decodeUnknownSync(SyncedLogSchema)(unreadable)).toEqual(unreadable);
  });

  it("accepts an assigned paste log whose raw text was dropped", () => {
    const assigned = { ...log, appVersion: null, gameId: "game-1", origin: "paste", rawLog: null, status: "assigned", tokenId: null };
    expect(S.decodeUnknownSync(SyncedLogSchema)(assigned)).toEqual(assigned);
  });

  it("rejects an unknown status or origin", () => {
    expect(() => S.decodeUnknownSync(SyncedLogSchema)({ ...log, status: "archived" })).toThrow();
    expect(() => S.decodeUnknownSync(SyncedLogSchema)({ ...log, origin: "email" })).toThrow();
  });
});

describe("SyncedLogPreviewSchema", () => {
  it("allows an ambiguous side with no winner", () => {
    const ambiguous = { localPlayerName: null, opponentArchetypeDetected: null, opponentName: null, players: ["a", "b"], winner: null };
    expect(S.decodeUnknownSync(SyncedLogPreviewSchema)(ambiguous)).toEqual(ambiguous);
  });

  it("rejects a winner outside local/opponent", () => {
    expect(() => S.decodeUnknownSync(SyncedLogPreviewSchema)({ ...preview, winner: "self" })).toThrow();
  });
});
