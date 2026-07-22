import { Effect } from "effect";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { parseGameLog } from "../parser.js";

const MILL_LOG = readFileSync(
  fileURLToPath(
    new URL("./fixtures/slowking-vs-froslass-mill.log", import.meta.url),
  ),
  "utf8",
);

describe("parseGameLog — mill matchup fixture (Freezing Shroud / Cursed Roots)", () => {
  it("parses with high coverage (<5% unparsed)", () => {
    const result = Effect.runSync(parseGameLog(MILL_LOG, "cdierkens"));
    const nonBlank = MILL_LOG.split("\n").filter((l) => l.trim().length > 0);
    const ratio = result.unparsedLines.length / nonBlank.length;
    expect(ratio).toBeLessThan(0.05);
    expect(result.entries.length).toBeGreaterThan(200);
  });

  it("emits damage counter events as DAMAGE entries", () => {
    const result = Effect.runSync(parseGameLog(MILL_LOG, "cdierkens"));
    const damageEntries = result.entries.filter((e) => e.kind === "DAMAGE");
    // "put N damage counters on X" + "put a damage counter on X" both count.
    expect(damageEntries.length).toBeGreaterThan(30);
  });

  it("classifies Boss's Orders / Switch as PROMOTE", () => {
    const result = Effect.runSync(parseGameLog(MILL_LOG, "cdierkens"));
    const promoteBySwitch = result.entries.filter(
      (e) =>
        e.kind === "PROMOTE" &&
        // Slowpoke promoted after Boss's Orders redirects.
        (e.meta.toName === "Slowpoke" || e.meta.toName === "Smoochum"),
    );
    expect(promoteBySwitch.length).toBeGreaterThan(0);
  });

  it("records cdierkens as the winner", () => {
    const result = Effect.runSync(parseGameLog(MILL_LOG, "cdierkens"));
    expect(result.entries.some((e) => e.kind === "WIN")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Regression baseline — see .scratch/decomp/README.md
// ---------------------------------------------------------------------------

describe("parseGameLog — mill fixture regression baseline", () => {
  it("emits the exact expected kind counts", () => {
    const result = Effect.runSync(parseGameLog(MILL_LOG, "cdierkens"));
    const counts = new Map<string, number>();
    for (const e of result.entries)
      counts.set(e.kind, (counts.get(e.kind) ?? 0) + 1);
    const expected: Record<string, number> = {
      ADD_TO_HAND: 7,
      ATTACH_ENERGY: 12,
      ATTACK: 5,
      COIN_FLIP: 1,
      DAMAGE: 46,
      DISCARD_FROM_HAND: 7,
      DISCARD_FROM_POKEMON: 11,
      DRAW_EFFECT: 24,
      DRAW_FOR_TURN: 12,
      EVOLVE: 7,
      ITEM_ACTIVATED: 3,
      KNOCK_OUT: 7,
      MENU_CHOICE: 2,
      OPENING_HAND_DRAW: 2,
      PLAY_ITEM: 26,
      PLAY_POKEMON: 11,
      PLAY_STADIUM: 3,
      PLAY_TOOL: 1,
      PROMOTE: 8,
      PUT_ON_TOP: 2,
      RECOVER_TO_HAND: 1,
      RETREAT: 4,
      SHUFFLE: 21,
      TAKE_PRIZE: 3,
      TURN_END: 4,
      TURN_ORDER_CHOICE: 1,
      TURN_START: 12,
      UNPARSED: 1,
      USE_ABILITY: 18,
      WIN: 1,
    };
    for (const [kind, n] of Object.entries(expected)) {
      expect(counts.get(kind) ?? 0, `kind ${kind}`).toBe(n);
    }
    expect(result.entries.length).toBe(263);
  });

  it("has 1 unparsed line today (target: 0 after template-parser cutover)", () => {
    const result = Effect.runSync(parseGameLog(MILL_LOG, "cdierkens"));
    expect(result.unparsedLines.length).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Known parser gaps — documented by template diff against ground truth.
// ---------------------------------------------------------------------------

describe("parseGameLog — mill known gaps (it.fails)", () => {
  it.fails(
    "handles damage-counter movement (template: blog_loc_player_moved_dc)",
    () => {
      const result = Effect.runSync(parseGameLog(MILL_LOG, "cdierkens"));
      const line =
        "TSLAUJ moved 2 damage counters from TSLAUJ's Trevenant to TSLAUJ's Latias ex.";
      const isUnparsed = result.unparsedLines.some((u) => u.raw === line);
      expect(isUnparsed).toBe(false);
    },
  );
});
