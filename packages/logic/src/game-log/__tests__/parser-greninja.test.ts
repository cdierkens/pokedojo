import { Effect } from "effect";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { parseGameLog } from "../parser.js";

const GRENINJA_LOG = readFileSync(
  fileURLToPath(
    new URL("./fixtures/slowking-vs-greninja.log", import.meta.url),
  ),
  "utf8",
);

describe("parseGameLog — Mega Greninja loss fixture", () => {
  it("parses with high coverage (<5% unparsed)", () => {
    const result = Effect.runSync(parseGameLog(GRENINJA_LOG, "cdierkens"));
    const nonBlank = GRENINJA_LOG.split("\n").filter(
      (l) => l.trim().length > 0,
    );
    const ratio = result.unparsedLines.length / nonBlank.length;
    expect(ratio).toBeLessThan(0.05);
  });

  it("classifies the game as an opponent win (emits LOSE)", () => {
    const result = Effect.runSync(parseGameLog(GRENINJA_LOG, "cdierkens"));
    const loseEntries = result.entries.filter((e) => e.kind === "LOSE");
    expect(loseEntries.length).toBeGreaterThan(0);
  });

  it("captures Mortal Shuriken damage-counter attack as DAMAGE (60)", () => {
    const result = Effect.runSync(parseGameLog(GRENINJA_LOG, "cdierkens"));
    const shuriken = result.entries.find(
      (e) => e.kind === "DAMAGE" && e.meta.amount === 60,
    );
    expect(shuriken).toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// Regression baseline — see .scratch/decomp/README.md
// ---------------------------------------------------------------------------

describe("parseGameLog — greninja fixture regression baseline", () => {
  it("emits the exact expected kind counts", () => {
    const result = Effect.runSync(parseGameLog(GRENINJA_LOG, "cdierkens"));
    const counts = new Map<string, number>();
    for (const e of result.entries)
      counts.set(e.kind, (counts.get(e.kind) ?? 0) + 1);
    const expected: Record<string, number> = {
      ADD_TO_HAND: 9,
      ATTACH_ENERGY: 12,
      ATTACK: 2,
      COIN_FLIP: 1,
      DAMAGE: 5,
      DISCARD_FROM_HAND: 5,
      DISCARD_FROM_POKEMON: 6,
      DRAW_EFFECT: 17,
      DRAW_FOR_TURN: 9,
      EVOLVE: 7,
      ITEM_ACTIVATED: 2,
      KNOCK_OUT: 7,
      LOSE: 1,
      MENU_CHOICE: 1,
      OPENING_HAND_DRAW: 2,
      PLAY_ITEM: 15,
      PLAY_POKEMON: 11,
      PLAY_STADIUM: 1,
      PLAY_TOOL: 1,
      PROMOTE: 8,
      RETREAT: 5,
      SHUFFLE: 16,
      TAKE_PRIZE: 5,
      TURN_END: 3,
      TURN_ORDER_CHOICE: 1,
      TURN_START: 9,
      UNPARSED: 3,
      USE_ABILITY: 12,
    };
    for (const [kind, n] of Object.entries(expected)) {
      expect(counts.get(kind) ?? 0, `kind ${kind}`).toBe(n);
    }
    expect(result.entries.length).toBe(176);
  });

  it("has 3 unparsed lines today (target: 0 after template-parser cutover)", () => {
    const result = Effect.runSync(parseGameLog(GRENINJA_LOG, "cdierkens"));
    expect(result.unparsedLines.length).toBe(3);
  });
});

// ---------------------------------------------------------------------------
// Known parser gaps — documented by template diff against ground truth.
// ---------------------------------------------------------------------------

describe("parseGameLog — greninja known gaps (it.fails)", () => {
  it.fails(
    "handles opponent 'drew a card' (template: blog_loc_drew_card with cardName='a card')",
    () => {
      const result = Effect.runSync(parseGameLog(GRENINJA_LOG, "cdierkens"));
      const line = "Kingofslowbros drew a card.";
      const stillUnparsed = result.unparsedLines.filter(
        (u) => u.raw === line,
      );
      // All 3 occurrences should be handled after cutover.
      expect(stillUnparsed.length).toBe(0);
    },
  );

  it.fails(
    "captures compound attack with Resistance modifier — full damage numbers preserved (template: blog_loc_resistant_attack)",
    () => {
      const result = Effect.runSync(parseGameLog(GRENINJA_LOG, "cdierkens"));
      // L159: Mirage Barrage 90 damage, -30 Resistance
      const mirage = result.entries.find(
        (e) =>
          e.kind === "ATTACK" &&
          e.meta.attackName === "Mirage Barrage",
      );
      expect(mirage).toBeDefined();
      expect(mirage?.kind === "ATTACK" && mirage.meta.damage).toBe(90);
      expect(
        mirage?.kind === "ATTACK" && mirage.meta.targetName,
      ).toContain("Slowking");
    },
  );

  it.fails(
    "captures compound attack with Weakness modifier — full damage numbers preserved (template: blog_loc_weak_attack)",
    () => {
      const result = Effect.runSync(parseGameLog(GRENINJA_LOG, "cdierkens"));
      // L205: Shinobi Blade 340 damage, +170 Weakness
      const shinobi = result.entries.find(
        (e) =>
          e.kind === "ATTACK" &&
          e.meta.attackName === "Shinobi Blade",
      );
      expect(shinobi).toBeDefined();
      expect(shinobi?.kind === "ATTACK" && shinobi.meta.damage).toBe(340);
      expect(
        shinobi?.kind === "ATTACK" && shinobi.meta.targetName,
      ).toContain("Mega Kangaskhan");
    },
  );
});
