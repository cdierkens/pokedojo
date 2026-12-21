import type { CardSearchResult } from "@pokedojo/db";

import { RULESETS } from "@pokedojo/logic";
import { Option } from "effect";
import { describe, expect, it } from "vitest";

import {
  cardsCommand,
  facetsToJson,
  formatCard,
  keepLatestPerName,
  parseLiveRef,
  tokenize,
} from "./cards.js";
import { parseCommandArgs } from "./test-cli.js";

const makeCard = (overrides: Partial<CardSearchResult> = {}): CardSearchResult => ({
  abilities: null,
  attacks: null,
  category: null,
  dexId: null,
  docId: "sv08-076",
  effect: null,
  energyType: null,
  evolveFrom: null,
  hp: null,
  image: null,
  liveCode: "SSP",
  localId: "076",
  name: "Card",
  rarity: null,
  regulationMark: null,
  resistances: null,
  retreat: null,
  searchTokens: [],
  setId: "sv08",
  setName: "",
  stage: null,
  subtypes: null,
  suffix: null,
  trainerType: null,
  types: null,
  weaknesses: null,
  ...overrides,
});

const ruleset = RULESETS[0] ?? "standard";

describe("ops cards", () => {
  it("parses lookups with defaults and explicit flags", async () => {
    expect(await parseCommandArgs(cardsCommand, [])).toEqual({
      all: false,
      evalFunctions: false,
      exact: false,
      format: Option.none(),
      id: Option.none(),
      json: false,
      limit: Option.none(),
      name: Option.none(),
      onlyEmpty: false,
      reclassifyFunctions: false,
      reviewFunctions: false,
      ruleset: Option.none(),
      searchFunctions: Option.none(),
    });

    expect(
      await parseCommandArgs(cardsCommand, [
        "Munkidori",
        "--all",
        "--exact",
        "--json",
        "--ruleset",
        ruleset,
        "--limit",
        "5",
      ]),
    ).toMatchObject({
      all: true,
      exact: true,
      json: true,
      limit: Option.some(5),
      name: Option.some("Munkidori"),
      ruleset: Option.some(ruleset),
    });
  });

  it("parses the --format alias and --id lookup", async () => {
    const parsed = await parseCommandArgs(cardsCommand, [
      "--id",
      "SSP-076",
      "--format",
      ruleset,
    ]);
    expect(parsed.id).toEqual(Option.some("SSP-076"));
    expect(parsed.format).toEqual(Option.some(ruleset));
    expect(parsed.name).toEqual(Option.none());
  });

  it("parses TCG Live refs in dash, colon, and space forms", () => {
    expect(parseLiveRef("SSP-076")).toEqual({ collectorNumber: "76", setCode: "SSP" });
    expect(parseLiveRef("TEF:114")).toEqual({ collectorNumber: "114", setCode: "TEF" });
    expect(parseLiveRef("ssp 0076")).toEqual({ collectorNumber: "76", setCode: "SSP" });
    expect(parseLiveRef("sv08-076a")).toEqual({ collectorNumber: "76a", setCode: "SV08" });
    expect(parseLiveRef("not-a-ref")).toBeNull();
    expect(parseLiveRef("SSP-")).toBeNull();
  });

  it("formats a full Pokémon card with stats, abilities, attacks, weakness, and retreat", () => {
    const output = formatCard(
      makeCard({
        abilities: [{ effect: "Draw a card.", name: "Buddy", type: "Ability" }],
        attacks: [
          {
            cost: ["Darkness", "Colorless"],
            damage: "100",
            effect: "Poison the Active Pokémon.",
            name: "Dirty Headbutt",
          },
        ],
        category: "Pokémon",
        evolveFrom: "Fezandipiti",
        hp: 110,
        name: "Munkidori",
        regulationMark: "H",
        retreat: 2,
        setName: "Twilight Masquerade",
        stage: "Basic",
        types: ["Darkness"],
        weaknesses: [{ type: "Grass", value: "×2" }],
      }),
    );

    expect(output).toContain(
      "Munkidori — 110 HP — Basic Pokémon [Darkness] — Reg H — Twilight Masquerade",
    );
    expect(output).toContain("  Evolves from: Fezandipiti");
    expect(output).toContain("  Ability — Buddy: Draw a card.");
    expect(output).toContain("  Attack — Dirty Headbutt  [Darkness / Colorless]  100 — Poison the Active Pokémon.");
    expect(output).toContain("  Weakness: Grass ×2");
    expect(output).toContain("  Retreat: 2");
  });

  it("formats a trainer card with effect and trainer type", () => {
    const output = formatCard(
      makeCard({
        category: "Trainer",
        effect: "Search your deck for a Pokémon.",
        name: "Buddy-Buddy Poffin",
        trainerType: "Item",
      }),
    );

    expect(output).toContain("Buddy-Buddy Poffin — Trainer");
    expect(output).toContain("  Effect: Search your deck for a Pokémon.");
    expect(output).toContain("  Trainer: Item");
  });

  it("keeps the newest printing per name and sorts by name", () => {
    const cards = [
      makeCard({ name: "Pikachu", regulationMark: "G", setName: "Zeta" }),
      makeCard({ name: "Budew", regulationMark: "H", setName: "Omega" }),
      makeCard({ name: "Pikachu", regulationMark: "H", setName: "Alpha" }),
      makeCard({ name: "Pikachu", regulationMark: "H", setName: "Beta" }),
    ];

    const kept = keepLatestPerName(cards);

    expect(kept.map((card) => [card.name, card.regulationMark, card.setName])).toEqual([
      ["Budew", "H", "Omega"],
      ["Pikachu", "H", "Beta"],
    ]);
  });

  it("tokenizes lowercased alphanumeric words without stop words", () => {
    expect(tokenize("The Boss's Orders!")).toEqual(["boss", "orders"]);
    expect(tokenize("a I of to")).toEqual([]);
    expect(tokenize("Iron Hands ex")).toEqual(["iron", "hands", "ex"]);
  });

  it("serializes facet sets as arrays", () => {
    const output = facetsToJson({
      category: new Set(["pokemon", "trainer"]),
      hp: { min: 100 },
    });
    expect(output).toEqual({ category: ["pokemon", "trainer"], hp: { min: 100 } });
  });
});
