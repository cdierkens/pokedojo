import { Effect, Option } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";

import type {
  ArchetypeSummary,
  Decklist,
  WeightedArchetypeSummary,
} from "../../apps/ingest/src/scripts/meta-analysis.js";

import {
  formatFooter,
  metaArchetypeCommand,
  metaCommand,
  metaStaplesCommand,
  metaTopCommand,
  metaVariantsCommand,
  renderTopTable,
  runMetaTop,
  summarizeArchetype,
} from "./meta.js";
import { parseCommandArgs, subcommandNames } from "./test-cli.js";

const ORIGINAL_EXIT_CODE = process.exitCode;

afterEach(() => {
  process.exitCode = ORIGINAL_EXIT_CODE;
  vi.restoreAllMocks();
});

describe("ops meta", () => {
  it("registers all four lookup subcommands", () => {
    expect(subcommandNames(metaCommand)).toEqual(["archetype", "staples", "top", "variants"]);
  });

  it("parses the top subcommand options", async () => {
    expect(await parseCommandArgs(metaTopCommand, [])).toEqual({
      json: false,
      limit: 15,
      raw: false,
      window: 90,
    });
    expect(
      await parseCommandArgs(metaTopCommand, ["--raw", "--json", "-w", "30", "-l", "5"]),
    ).toEqual({
      json: true,
      limit: 5,
      raw: true,
      window: 30,
    });
  });

  it("parses the staples subcommand options", async () => {
    expect(await parseCommandArgs(metaStaplesCommand, [])).toEqual({
      json: false,
      threshold: 0.3,
      tier1: 15,
      window: 90,
    });
    expect(
      await parseCommandArgs(metaStaplesCommand, [
        "--threshold",
        "0.5",
        "--tier1",
        "8",
        "-w",
        "30",
        "--json",
      ]),
    ).toEqual({
      json: true,
      threshold: 0.5,
      tier1: 8,
      window: 30,
    });
  });

  it("parses the archetype subcommand filters", async () => {
    const defaults = await parseCommandArgs(metaArchetypeCommand, ["Dragapult"]);
    expect(defaults).toEqual({
      card: Option.none(),
      json: false,
      name: "Dragapult",
      requires: [],
      variant: Option.none(),
      window: 90,
    });

    const explicit = await parseCommandArgs(metaArchetypeCommand, [
      "Dragapult",
      "--variant",
      "Dragapult Dusknoir",
      "--requires",
      "Fezandipiti",
      "--requires",
      "Dusknoir",
      "--card",
      "Counter Catcher",
      "--window",
      "14",
      "--json",
    ]);
    expect(explicit).toEqual({
      card: Option.some("Counter Catcher"),
      json: true,
      name: "Dragapult",
      requires: ["Fezandipiti", "Dusknoir"],
      variant: Option.some("Dragapult Dusknoir"),
      window: 14,
    });
  });

  it("parses the variants subcommand options", async () => {
    expect(await parseCommandArgs(metaVariantsCommand, ["Dragapult"])).toEqual({
      json: false,
      name: "Dragapult",
      window: 90,
    });
    expect(
      await parseCommandArgs(metaVariantsCommand, ["Dragapult", "--window", "30", "--json"]),
    ).toEqual({
      json: true,
      name: "Dragapult",
      window: 30,
    });
  });

  it("handles fetch failures with an error log and failing exit code", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    process.exitCode = undefined;

    await Effect.runPromise(
      runMetaTop(
        { json: false, limit: 15, raw: false, window: 90 },
        () => Promise.reject(new Error("bigquery down")),
      ),
    );

    expect(errorSpy).toHaveBeenCalledWith("Error: Failed to fetch meta: Error: bigquery down");
    expect(process.exitCode).toBe(1);
  });

  it("formats the decklist footer with latest ingest and prestige weights", () => {
    const withIngest = formatFooter(
      {
        decklists: [makeDeck({ archetype: "Dragapult" }), makeDeck({ archetype: "Raging Bolt" })],
        latestIngest: "2026-12-20T00:00:00.000Z",
        rowsFetched: 2,
        tournamentCount: 3,
      },
      30,
    );
    expect(withIngest).toContain("2 decklists from 3 tournaments");
    expect(withIngest).toContain("window: last 30d, latest ingest: 2026-12-20T00:00:00.000Z");
    expect(withIngest).toContain("Prestige weights: worlds=");
    expect(withIngest).toContain("international=");

    const withoutIngest = formatFooter(
      { decklists: [], latestIngest: null, rowsFetched: 0, tournamentCount: 0 },
      90,
    );
    expect(withoutIngest).toContain("0 decklists from 0 tournaments");
    expect(withoutIngest).toContain("latest ingest: never");
  });

  it("renders weighted and raw top tables and truncates to the limit", () => {
    const weighted: WeightedArchetypeSummary[] = [
      { archetype: "Dragapult", count: 20, score: 12.345, topPlacements: [1, 4] },
      { archetype: "Raging Bolt", count: 10, score: 5, topPlacements: [] },
      { archetype: "Charizard", count: 5, score: 1, topPlacements: [8] },
    ];
    const weightedTable = renderTopTable(weighted, 2, true);

    expect(weightedTable).toContain("Score");
    expect(weightedTable).toContain("Dragapult");
    expect(weightedTable).toContain("12.35");
    expect(weightedTable).toContain("1, 4");
    expect(weightedTable).toContain("Raging Bolt");
    expect(weightedTable).not.toContain("Charizard");

    const raw: ArchetypeSummary[] = [
      { archetype: "Dragapult", count: 20, topPlacements: [2] },
    ];
    const rawTable = renderTopTable(raw, 5, false);
    expect(rawTable).not.toContain("Score");
    expect(rawTable).toContain("Dragapult");
    expect(rawTable).toContain("20");
  });

  it("summarizes placements, recent results, score, and tech pieces", () => {
    const decks: Decklist[] = [
      makeDeck({
        archetype: "Dragapult",
        cards: [
          { category: "pokemon", count: 1, name: "Budew" },
          { category: "trainer", count: 4, name: "Rare Candy" },
        ],
        eventType: "worlds",
        placement: 1,
        tournamentName: "Worlds",
      }),
      makeDeck({
        archetype: "Dragapult",
        cards: [
          { category: "pokemon", count: 2, name: "Budew" },
          { category: "trainer", count: 1, name: "Counter Catcher" },
        ],
        eventType: "regional",
        placement: 4,
        tournamentName: "Regional A",
      }),
      makeDeck({
        archetype: "Dragapult",
        cards: [
          { category: "pokemon", count: 1, name: "Budew" },
          { category: "trainer", count: 2, name: "Counter Catcher" },
        ],
        placement: 8,
        tournamentName: "Regional B",
      }),
      makeDeck({
        archetype: "Dragapult",
        cards: [{ category: "trainer", count: 1, name: "Counter Catcher" }],
        placement: 20,
      }),
      makeDeck({
        archetype: "Dragapult",
        cards: [{ category: "pokemon", count: 1, name: "Budew" }],
        placement: 40,
      }),
    ];

    const summary = summarizeArchetype(decks);

    expect(summary.count).toBe(5);
    expect(summary.placementDist).toEqual({
      "1st": 1,
      other: 1,
      "top-4": 1,
      "top-8": 1,
      "top-32": 1,
    });
    expect(summary.recentPlacements.map((entry) => entry.placement)).toEqual([1, 4, 8, 20, 40]);
    expect(summary.recentPlacements[0]).toEqual({
      eventType: "worlds",
      placement: 1,
      tournamentName: "Worlds",
    });
    expect(summary.techPieces).toEqual([
      { cardName: "Budew", inclusion: 0.8 },
      { cardName: "Counter Catcher", inclusion: 0.6 },
    ]);
    expect(summary.score).toBeGreaterThan(0);
  });
});

function makeDeck(overrides: Partial<Decklist> = {}): Decklist {
  return {
    archetype: "Dragapult",
    cards: [{ category: "pokemon", count: 1, name: "Pikachu" }],
    ...overrides,
  };
}
