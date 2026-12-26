import { TRACKED_SOURCES } from "@pokedojo/db";
import { parseBattleLog, parseDecklist } from "@pokedojo/logic";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { CLI_COMMANDS, DECKLISTS, GAME_LOGS, SEARCH_QUERIES, SOURCE_CATALOG, TALKING_POINTS } from "./demo-artifacts";

describe("showcase demo artifacts", () => {
  it("catalogs 18 sources with exactly the 16 tracked ones", () => {
    expect(SOURCE_CATALOG).toHaveLength(18);
    const trackedIds = SOURCE_CATALOG.filter((s) => s.tracked).map((s) => s.id);
    expect(trackedIds).toHaveLength(16);
    expect(trackedIds.sort()).toEqual([...TRACKED_SOURCES].sort());
    expect(trackedIds).not.toContain("twitter");
    expect(SOURCE_CATALOG.find((s) => s.id === "twitter")?.tracked).toBe(false);
    expect(trackedIds).toEqual(
      expect.arrayContaining([
        "limitless-play-decklists",
        "pokegym-articles",
        "rss-feeds",
        "youtube-creators",
      ]),
    );
    expect(SOURCE_CATALOG.every((s) => s.id.length > 0 && s.name.length > 0)).toBe(true);
  });

  it("parses the Dragapult Dusknoir decklist to exactly 60 cards", () => {
    const deck = DECKLISTS[0];
    expect(deck).toBeDefined();
    const parsed = parseDecklist(deck.body);
    const total = parsed.sections.reduce((sum, s) => sum + s.entries.reduce((n, e) => n + e.count, 0), 0);
    expect(total).toBe(60);
    expect(parsed.sections.map((s) => s.type)).toEqual(["Pokémon", "Trainer", "Energy"]);
  });

  it("exposes parseable game logs", () => {
    expect(GAME_LOGS.length).toBeGreaterThan(0);
    for (const log of GAME_LOGS) {
      expect(log.body.startsWith("Setup")).toBe(true);
      expect(log.body.length).toBeGreaterThan(100);
    }
  });

  it("the fuller Dragapult log parses against the game's own templates", () => {
    const log = GAME_LOGS[1];
    expect(log).toBeDefined();
    const result = Effect.runSync(
      parseBattleLog(log.body, { localPlayerName: "me" }).pipe(Effect.either),
    );
    expect(result._tag).toBe("Right");
  });

  it("exposes copy-ready CLI commands and search queries", () => {
    expect(CLI_COMMANDS.every((c) => c.command.startsWith("pnpm ops"))).toBe(true);
    expect(SEARCH_QUERIES.every((q) => q.query.length > 0 && q.result.length > 0)).toBe(true);
    expect(TALKING_POINTS.length).toBeGreaterThan(0);
  });
});