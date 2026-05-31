import { describe, expect, it } from "vitest";

import type { ExtractedAction } from "../schemas.js";

import { normalizeAction, normalizeActions } from "../normalize-actions.js";

describe("normalizeAction", () => {
  it("passes through a valid PLAY_ITEM with cardId", () => {
    const input: ExtractedAction = { kind: "PLAY_ITEM", meta: { cardId: "sv06-161" } };
    const result = normalizeAction(input);
    expect(result).toEqual({ kind: "PLAY_ITEM", meta: { cardId: "sv06-161" } });
  });

  it("passes through ATTACH_ENERGY with cardId and targetId", () => {
    const input: ExtractedAction = {
      kind: "ATTACH_ENERGY",
      meta: { cardId: "sv-energy-psychic", targetId: "sv06-092" },
    };
    const result = normalizeAction(input);
    expect(result).toEqual({
      kind: "ATTACH_ENERGY",
      meta: { cardId: "sv-energy-psychic", targetId: "sv06-092" },
    });
  });

  it("passes through ATTACK with attackName", () => {
    const input: ExtractedAction = {
      kind: "ATTACK",
      meta: { attackName: "Phantom Dive", damage: 200 },
    };
    const result = normalizeAction(input);
    expect(result).toEqual({ kind: "ATTACK", meta: { attackName: "Phantom Dive", damage: 200 } });
  });

  it("passes through USE_ABILITY with abilityName and cardId", () => {
    const input: ExtractedAction = {
      kind: "USE_ABILITY",
      meta: { abilityName: "Lunar Cycle", cardId: "sv04-091" },
    };
    const result = normalizeAction(input);
    expect(result).toEqual({
      kind: "USE_ABILITY",
      meta: { abilityName: "Lunar Cycle", cardId: "sv04-091" },
    });
  });

  it("passes through PASS with empty meta", () => {
    const input: ExtractedAction = { kind: "PASS", meta: {} };
    const result = normalizeAction(input);
    expect(result).toEqual({ kind: "PASS", meta: {} });
  });

  it("passes through game events like KNOCK_OUT", () => {
    const input: ExtractedAction = {
      kind: "KNOCK_OUT",
      meta: { source: "Phantom Dive", targetId: "sv06-088" },
    };
    const result = normalizeAction(input);
    expect(result).toEqual({
      kind: "KNOCK_OUT",
      meta: { source: "Phantom Dive", targetId: "sv06-088" },
    });
  });

  it("maps unknown kinds to UNCLASSIFIED", () => {
    const input: ExtractedAction = {
      detail: "Buddy-Buddy Poffin",
      kind: "PLAY_CARD",
      meta: { cardId: "sv06-161" },
    };
    const result = normalizeAction(input);
    expect(result).toEqual({
      kind: "UNCLASSIFIED",
      raw_description: "PLAY_CARD: Buddy-Buddy Poffin",
    });
  });

  it("maps kind with null meta to UNCLASSIFIED when meta is required", () => {
    const input: ExtractedAction = { kind: "PLAY_ITEM", meta: null };
    const result = normalizeAction(input);
    expect(result).toEqual({
      kind: "UNCLASSIFIED",
      raw_description: "PLAY_ITEM",
    });
  });

  it("maps kind with missing required meta fields to UNCLASSIFIED", () => {
    // ATTACH_ENERGY requires cardId AND targetId
    const input: ExtractedAction = { kind: "ATTACH_ENERGY", meta: { cardId: "sv-energy-psychic" } };
    const result = normalizeAction(input);
    expect(result).toEqual({
      kind: "UNCLASSIFIED",
      raw_description: "ATTACH_ENERGY",
    });
  });

  it("preserves explicit UNCLASSIFIED entries from LLM", () => {
    const input: ExtractedAction = {
      kind: "UNCLASSIFIED",
      raw_description: "player did something unclear",
    };
    const result = normalizeAction(input);
    expect(result).toEqual({
      kind: "UNCLASSIFIED",
      raw_description: "player did something unclear",
    });
  });

  it("handles RETREAT with costPaid meta", () => {
    const input: ExtractedAction = { kind: "RETREAT", meta: { costPaid: 2 } };
    const result = normalizeAction(input);
    expect(result).toEqual({ kind: "RETREAT", meta: { costPaid: 2 } });
  });
});

describe("normalizeActions", () => {
  it("normalizes an array of extracted actions", () => {
    const inputs: ExtractedAction[] = [
      { kind: "PLAY_ITEM", meta: { cardId: "sv06-161" } },
      { detail: "mystery play", kind: "INVALID_KIND" },
      { kind: "ATTACK", meta: { attackName: "Phantom Dive", damage: 200 } },
    ];
    const results = normalizeActions(inputs);
    expect(results).toHaveLength(3);
    expect(results[0].kind).toBe("PLAY_ITEM");
    expect(results[1]).toEqual({ kind: "UNCLASSIFIED", raw_description: "INVALID_KIND: mystery play" });
    expect(results[2].kind).toBe("ATTACK");
  });

  it("returns empty array for empty input", () => {
    expect(normalizeActions([])).toEqual([]);
  });
});
