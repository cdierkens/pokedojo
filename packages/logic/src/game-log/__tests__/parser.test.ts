import { Effect } from "effect";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { parseGameLog } from "../parser.js";

const SAMPLE_LOG = readFileSync(
  fileURLToPath(new URL("./fixtures/slowking-vs-beedrill.log", import.meta.url)),
  "utf8",
);

describe("parseGameLog — skeleton", () => {
  it("returns a ParsedGameLog value for a real log", () => {
    const result = Effect.runSync(parseGameLog(SAMPLE_LOG, "cdierkens"));
    expect(result).toBeDefined();
    expect(result.entries).toBeInstanceOf(Array);
    expect(result.unparsedLines).toBeInstanceOf(Array);
  });

  it("records the self handle on the result", () => {
    const result = Effect.runSync(parseGameLog(SAMPLE_LOG, "cdierkens"));
    expect(result.selfHandle).toBe("cdierkens");
  });

  it("returns raw source unchanged", () => {
    const result = Effect.runSync(parseGameLog(SAMPLE_LOG, "cdierkens"));
    expect(result.source).toBe(SAMPLE_LOG);
  });

  it("parses the sample log with high coverage (<5% unparsed)", () => {
    const result = Effect.runSync(parseGameLog(SAMPLE_LOG, "cdierkens"));
    const nonBlank = SAMPLE_LOG.split("\n").filter((l) => l.trim().length > 0);
    const ratio = result.unparsedLines.length / nonBlank.length;
    expect(ratio).toBeLessThan(0.05);
    expect(result.entries.length).toBeGreaterThan(100);
  });

  it("emits key entry kinds from the sample log", () => {
    const result = Effect.runSync(parseGameLog(SAMPLE_LOG, "cdierkens"));
    const kinds = new Set(result.entries.map((e) => e.kind));
    expect(kinds.has("COIN_FLIP")).toBe(true);
    expect(kinds.has("TURN_ORDER_CHOICE")).toBe(true);
    expect(kinds.has("OPENING_HAND_DRAW")).toBe(true);
    expect(kinds.has("TURN_START")).toBe(true);
    expect(kinds.has("ATTACK")).toBe(true);
    expect(kinds.has("KNOCK_OUT")).toBe(true);
    expect(kinds.has("TAKE_PRIZE")).toBe(true);
    expect(kinds.has("WIN")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Regression baseline — see .scratch/decomp/README.md
//
// These lock down current parser behavior against the ground-truth template
// set extracted from PTCG Live's localization bundle. If a change to the
// parser (including the future template-driven engine) shifts any count,
// this test fails loudly and forces a conscious decision.
// ---------------------------------------------------------------------------

describe("parseGameLog — beedrill fixture regression baseline", () => {
  it("emits the exact expected kind counts", () => {
    const result = Effect.runSync(parseGameLog(SAMPLE_LOG, "cdierkens"));
    const counts = new Map<string, number>();
    for (const e of result.entries)
      counts.set(e.kind, (counts.get(e.kind) ?? 0) + 1);
    const expected: Record<string, number> = {
      ADD_TO_HAND: 9,
      ATTACH_ENERGY: 12,
      ATTACK: 6,
      COIN_FLIP: 1,
      DAMAGE: 4,
      DISCARD_FROM_HAND: 9,
      DISCARD_FROM_POKEMON: 8,
      DRAW_EFFECT: 32,
      DRAW_FOR_TURN: 9,
      EVOLVE: 12,
      ITEM_ACTIVATED: 4,
      KNOCK_OUT: 8,
      MENU_CHOICE: 3,
      OPENING_HAND_DRAW: 2,
      PLAY_ITEM: 32,
      PLAY_POKEMON: 12,
      PLAY_STADIUM: 2,
      PLAY_TOOL: 2,
      PROMOTE: 10,
      PUT_ON_BOTTOM: 2,
      PUT_ON_TOP: 1,
      RECOVER_TO_HAND: 2,
      RETREAT: 5,
      SHUFFLE: 28,
      TAKE_PRIZE: 5,
      TURN_END: 2,
      TURN_ORDER_CHOICE: 1,
      TURN_START: 9,
      UNPARSED: 2,
      USE_ABILITY: 8,
      WIN: 1,
    };
    for (const [kind, n] of Object.entries(expected)) {
      expect(counts.get(kind) ?? 0, `kind ${kind}`).toBe(n);
    }
    expect(result.entries.length).toBe(243);
  });

  it("has 2 unparsed lines today (target: 0 after template-parser cutover)", () => {
    const result = Effect.runSync(parseGameLog(SAMPLE_LOG, "cdierkens"));
    expect(result.unparsedLines.length).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// Known parser gaps — documented by template diff against ground truth.
// Marked `it.fails()` so they'll flip to green once the template-driven
// parser lands. If the current parser accidentally starts handling these
// (e.g. via a stray regex addition), these tests will loudly point at it.
// ---------------------------------------------------------------------------

describe("parseGameLog — beedrill known gaps (it.fails)", () => {
  it.fails(
    "handles 'shuffled their Prize cards' (template: blog_loc_shuffled_prizes)",
    () => {
      const result = Effect.runSync(parseGameLog(SAMPLE_LOG, "cdierkens"));
      const line = "Wonder_Squid shuffled their Prize cards.";
      const isUnparsed = result.unparsedLines.some((u) => u.raw === line);
      expect(isUnparsed).toBe(false);
    },
  );

  it.fails(
    "handles 'moved N cards to the Prize cards' (template: blog_loc_move_to_prizes)",
    () => {
      const result = Effect.runSync(parseGameLog(SAMPLE_LOG, "cdierkens"));
      const line =
        "Wonder_Squid moved Wonder_Squid's 4 cards to the Prize cards.";
      const isUnparsed = result.unparsedLines.some((u) => u.raw === line);
      expect(isUnparsed).toBe(false);
    },
  );
});
