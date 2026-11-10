import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { RawItemRow } from "../../../bigquery/schema.js";
import type { PassContext } from "../../types.js";

import { normalizePass } from "../pass-normalize.js";

// The normalize pass never touches llm, so we pass a minimal context
// eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- test stub for unused dependency
const STUB_CTX = {
  llm: {},
  params: {},
  passOutputs: {},
  runId: "test-run-1",
} as PassContext;

function makeCardRow(overrides: Partial<RawItemRow> = {}): RawItemRow {
  return {
    category: "core",
    content_hash: "def456",
    content_type: "card",
    ingested_at: "2025-01-01T00:00:00Z",
    metadata: {
      abilities: null,
      attacks: [{ cost: ["Fire", "Fire"], damage: "120", name: "Flamethrower" }],
      category: "Pokemon",
      hp: 180,
      image: "https://assets.tcgdex.net/en/sv/sv08/076",
      liveCode: "SSP",
      localId: "076",
      name: "Charizard ex",
      rarity: "Double Rare",
      regulationMark: "H",
      retreat: 2,
      setId: "sv08",
      setName: "Surging Sparks",
      stage: "Stage 2",
      subtypes: ["ex"],
      types: ["Fire"],
    },
    published_at: "2025-01-01T00:00:00Z",
    row_id: "tcgdex:sv08-076:run1",
    run_id: "run1",
    source: "tcgdex",
    source_item_id: "sv08-076",
    tags: [],
    title: "Charizard ex",
    ...overrides,
  };
}

function makeSetRow(overrides: Partial<RawItemRow> = {}): RawItemRow {
  return {
    category: "core",
    content_hash: "abc123",
    content_type: "set",
    ingested_at: "2025-01-01T00:00:00Z",
    metadata: {
      cardCount: 252,
      era: "sv",
      liveCode: "SSP",
      name: "Surging Sparks",
      paddingWidth: 3,
      releaseDate: "2024-11-08",
      tcgdexId: "sv08",
    },
    published_at: "2024-11-08T00:00:00Z",
    row_id: "tcgdex:set:sv08:run1",
    run_id: "run1",
    source: "tcgdex",
    source_item_id: "set:sv08",
    tags: [],
    title: "Surging Sparks",
    ...overrides,
  };
}

function makeSetRowFor(liveCode: string, tcgdexId: string, name: string, paddingWidth = 3): RawItemRow {
  return makeSetRow({
    metadata: {
      cardCount: 100,
      era: "sv",
      liveCode,
      name,
      paddingWidth,
      releaseDate: null,
      tcgdexId,
    },
    row_id: `tcgdex:set:${tcgdexId}:run1`,
    source_item_id: `set:${tcgdexId}`,
    title: name,
  });
}

describe("card-normalizer pass", () => {
  it("normalizes set rows into NormalizedSetDoc", async () => {
    const items = [makeSetRow()];
    const result = await Effect.runPromise(normalizePass.execute(items, STUB_CTX));

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      cardCount: 252,
      collection: "sets",
      docId: "sv08",
      era: "sv",
      liveCode: "SSP",
      name: "Surging Sparks",
      paddingWidth: 3,
      releaseDate: "2024-11-08",
      tcgdexId: "sv08",
    });
  });

  it("normalizes card rows into NormalizedCardDoc", async () => {
    const items = [makeSetRow(), makeCardRow()];
    const result = await Effect.runPromise(normalizePass.execute(items, STUB_CTX));

    const card = result.find((r) => r.collection === "cards");
    expect(card).toMatchObject({
      attacks: [{ cost: ["Fire", "Fire"], damage: "120", name: "Flamethrower" }],
      collection: "cards",
      docId: "sv08-076",
      hp: 180,
      liveCode: "SSP",
      localId: "076",
      name: "Charizard ex",
      regulationMark: "H",
      stage: "Stage 2",
      types: ["Fire"],
    });
    // searchTokens should include name + attack name tokens
    expect(card).toHaveProperty("searchTokens", expect.arrayContaining(["charizard", "flamethrower"]));
  });

  it("passes through extended Pokémon fields (evolveFrom, weaknesses, suffix, dexId)", async () => {
    const items = [
      makeSetRowFor("ASC", "me02.5", "Ascended Heroes"),
      makeCardRow({
        metadata: {
          category: "Pokemon",
          dexId: [160],
          evolveFrom: "Croconaw",
          hp: 370,
          liveCode: "ASC",
          localId: "274",
          name: "Mega Feraligatr ex",
          resistances: [{ type: "Water", value: "-30" }],
          setId: "me02.5",
          setName: "Ascended Heroes",
          suffix: "ex",
          types: ["Water"],
          weaknesses: [{ type: "Lightning", value: "×2" }],
        },
        row_id: "tcgdex:me02.5-274:run1",
        source_item_id: "me02.5-274",
        title: "Mega Feraligatr ex",
      }),
    ];

    const result = await Effect.runPromise(normalizePass.execute(items, STUB_CTX));
    const card = result.find((r) => r.collection === "cards");
    expect(card).toMatchObject({
      dexId: [160],
      evolveFrom: "Croconaw",
      resistances: [{ type: "Water", value: "-30" }],
      suffix: "ex",
      weaknesses: [{ type: "Lightning", value: "×2" }],
    });
  });

  it("passes through trainerType and energyType", async () => {
    const items = [
      makeSetRowFor("SV9", "sv09", "Journey Together"),
      makeSetRowFor("TEF", "sv05", "Temporal Forces"),
      makeCardRow({
        metadata: {
          category: "Trainer",
          effect: "Search your deck for up to 2 Basic Pokémon or 1 Evolution Pokémon, reveal them, and put them into your hand. Then, shuffle your deck.",
          liveCode: "SV9",
          localId: "146",
          name: "Brock's Scouting",
          setId: "sv09",
          setName: "Journey Together",
          trainerType: "Supporter",
        },
        row_id: "tcgdex:sv09-146:run1",
        source_item_id: "sv09-146",
        title: "Brock's Scouting",
      }),
      makeCardRow({
        metadata: {
          category: "Energy",
          energyType: "Special",
          liveCode: "TEF",
          localId: "162",
          name: "Neo Upper Energy",
          setId: "sv05",
          setName: "Temporal Forces",
        },
        row_id: "tcgdex:sv05-162:run1",
        source_item_id: "sv05-162",
        title: "Neo Upper Energy",
      }),
    ];

    const result = await Effect.runPromise(normalizePass.execute(items, STUB_CTX));
    const cards = result.filter((r) => r.collection === "cards");
    expect(cards).toHaveLength(2);
    expect(cards[0]).toMatchObject({ trainerType: "Supporter" });
    expect(cards[1]).toMatchObject({ energyType: "Special" });
  });

  it("omits extended fields as null when absent", async () => {
    const items = [makeSetRow(), makeCardRow()];
    const result = await Effect.runPromise(normalizePass.execute(items, STUB_CTX));
    const card = result.find((r) => r.collection === "cards");
    expect(card).toMatchObject({
      dexId: null,
      energyType: null,
      evolveFrom: null,
      resistances: null,
      suffix: null,
      trainerType: null,
      weaknesses: null,
    });
  });

  it("builds searchTokens from effect text on Energy cards", async () => {
    const items = [
      makeSetRowFor("TWM", "sv06", "Twilight Masquerade"),
      makeCardRow({
        content_hash: "energy1",
        metadata: {
          category: "Energy",
          effect: "As long as this card is attached to a Pokémon, it provides every type of Energy but provides only 1 Energy at a time. If the Pokémon this card is attached to is Knocked Out by damage from an attack from your opponent's Pokémon, that player takes 1 fewer Prize card.",
          liveCode: "TWM",
          localId: "167",
          name: "Legacy Energy",
          setId: "sv06",
          setName: "Twilight Masquerade",
        },
        row_id: "tcgdex:sv06-167:run1",
        source_item_id: "sv06-167",
        title: "Legacy Energy",
      }),
    ];

    const result = await Effect.runPromise(normalizePass.execute(items, STUB_CTX));
    const card = result.find((r) => r.collection === "cards");
    expect(card).toHaveProperty("searchTokens", expect.arrayContaining(["legacy", "energy", "prize", "knocked", "fewer"]));
  });

  it("keeps single-letter owner tokens from card names", async () => {
    const items = [
      makeSetRowFor("JTG", "sv09", "Journey Together"),
      makeCardRow({
        metadata: {
          attacks: [
            {
              cost: ["Fire", "Lightning"],
              damage: "20×",
              effect: "This attack does 20 damage for each damage counter on this Pokémon.",
              name: "Powerful Rage",
            },
          ],
          category: "Pokemon",
          hp: 130,
          liveCode: "JTG",
          localId: "116",
          name: "N's Reshiram",
          regulationMark: "I",
          setId: "sv09",
          setName: "Journey Together",
          stage: "Basic",
          types: ["Dragon"],
        },
        row_id: "tcgdex:sv09-116:run1",
        source_item_id: "sv09-116",
        title: "N's Reshiram",
      }),
    ];

    const result = await Effect.runPromise(normalizePass.execute(items, STUB_CTX));
    const card = result.find((r) => r.collection === "cards");
    expect(card).toHaveProperty("searchTokens", expect.arrayContaining(["n", "reshiram"]));
  });

  it("handles mixed card and set rows", async () => {
    const items = [makeSetRow(), makeCardRow(), makeCardRow({
      content_hash: "ghi789",
      metadata: {
        attacks: [{ damage: "30", name: "Gnaw" }],
        category: "Pokemon",
        hp: 60,
        liveCode: "SSP",
        localId: "001",
        name: "Charmander",
        setId: "sv08",
        setName: "Surging Sparks",
        types: ["Fire"],
      },
      row_id: "tcgdex:sv08-001:run1",
      source_item_id: "sv08-001",
      title: "Charmander",
    })];

    const result = await Effect.runPromise(normalizePass.execute(items, STUB_CTX));
    expect(result).toHaveLength(3);
    expect(result.filter((r) => r.collection === "sets")).toHaveLength(1);
    expect(result.filter((r) => r.collection === "cards")).toHaveLength(2);
  });

  it("skips rows for tcgdex ids that were retired upstream", async () => {
    const retiredSet = makeSetRow({
      metadata: {
        cardCount: 30,
        contentType: "set",
        era: "swsh",
        liveCode: "SIT:TG",
        name: "Silver Tempest Trainer Gallery",
        paddingWidth: 3,
        releaseDate: "2022-11-11",
        tcgdexId: "swsh12.5tg",
      },
      row_id: "tcgdex:set:swsh12.5tg:run1",
      source_item_id: "set:swsh12.5tg",
      title: "Silver Tempest Trainer Gallery",
    });
    const retiredCard = makeCardRow({
      metadata: {
        attacks: [{ damage: "30", name: "Gnaw" }],
        category: "Pokemon",
        hp: 60,
        liveCode: "SIT:TG",
        localId: "TG01",
        name: "Heracross",
        setId: "swsh12.5tg",
        setName: "Silver Tempest Trainer Gallery",
        types: ["Fire"],
      },
      row_id: "tcgdex:swsh12.5tg-TG01:run1",
      source_item_id: "swsh12.5tg-TG01",
      title: "Heracross",
    });

    const result = await Effect.runPromise(normalizePass.execute([retiredSet, retiredCard, makeCardRow()], STUB_CTX));

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ collection: "cards", setId: "sv08" });
  });

  it("does not treat a retired set row and its replacement as a live-code collision", async () => {
    const retiredSet = makeSetRow({
      metadata: {
        cardCount: 30,
        contentType: "set",
        era: "swsh",
        liveCode: "SIT:TG",
        name: "Silver Tempest Trainer Gallery",
        paddingWidth: 3,
        releaseDate: "2022-11-11",
        tcgdexId: "swsh12.5tg",
      },
      row_id: "tcgdex:set:swsh12.5tg:run1",
      source_item_id: "set:swsh12.5tg",
      title: "Silver Tempest Trainer Gallery",
    });
    const replacementSet = makeSetRow({
      metadata: {
        cardCount: 30,
        contentType: "set",
        era: "swsh",
        liveCode: "SIT:TG",
        name: "Silver Tempest Trainer Gallery",
        paddingWidth: 3,
        releaseDate: "2022-11-11",
        tcgdexId: "swsh12tg",
      },
      row_id: "tcgdex:set:swsh12tg:run1",
      source_item_id: "set:swsh12tg",
      title: "Silver Tempest Trainer Gallery",
    });

    const result = await Effect.runPromise(normalizePass.execute([retiredSet, replacementSet], STUB_CTX));

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ collection: "sets", tcgdexId: "swsh12tg" });
  });

  it("skips rows with incomplete metadata", async () => {
    const items = [
      makeCardRow({ metadata: { name: "Incomplete" } }), // missing localId, liveCode, etc.
    ];
    const exit = await Effect.runPromiseExit(normalizePass.execute(items, STUB_CTX));
    expect(exit._tag).toBe("Failure");
  });

  it("fails loudly with IncompleteMetadataError including missing field names", async () => {
    const items = [makeCardRow({ metadata: { name: "Incomplete" }, row_id: "tcgdex:bad:1" })];
    const exit = await Effect.runPromiseExit(normalizePass.execute(items, STUB_CTX));
    expect(exit._tag).toBe("Failure");
    if (exit._tag !== "Failure") return;
    const err = exit.cause;
    const s = JSON.stringify(err);
    expect(s).toContain("IncompleteMetadataError");
    expect(s).toContain("tcgdex:bad:1");
    // Should list at least one specific missing field
    expect(s).toMatch(/localId|liveCode|setId|setName/);
  });

  it("fails loudly on malformed metadata JSON (not silent skip)", async () => {
    const items = [makeCardRow({ metadata: "{not valid json", row_id: "tcgdex:bad:2" })];
    const exit = await Effect.runPromiseExit(normalizePass.execute(items, STUB_CTX));
    expect(exit._tag).toBe("Failure");
    if (exit._tag !== "Failure") return;
    const s = JSON.stringify(exit.cause);
    expect(s).toContain("MalformedMetadataError");
    expect(s).toContain("tcgdex:bad:2");
  });

  it("parses metadata JSON strings (BigQuery returns JSON columns as strings)", async () => {
    const meta = {
      category: "Pokemon",
      hp: 110,
      liveCode: "SFA",
      localId: "057",
      name: "Munkidori",
      regulationMark: "H",
      setId: "sv06.5",
      setName: "Shrouded Fable",
    };
    const items = [
      makeSetRowFor("SFA", "sv06.5", "Shrouded Fable"),
      makeCardRow({ metadata: JSON.stringify(meta) }),
    ];
    const result = await Effect.runPromise(normalizePass.execute(items, STUB_CTX));
    const card = result.find((r) => r.collection === "cards");
    expect(card).toMatchObject({
      collection: "cards",
      docId: "sv06.5-057",
      liveCode: "SFA",
      name: "Munkidori",
      regulationMark: "H",
    });
  });

  it("uses tcgdex setId and localId verbatim when building card docId", async () => {
    const items = [
      makeSetRow({
        metadata: {
          cardCount: 25,
          era: "swsh",
          liveCode: "MEP",
          name: "MEP Black Star Promos",
          paddingWidth: 3,
          releaseDate: null,
          tcgdexId: "mep",
        },
        row_id: "tcgdex:set:mep:run1",
        source_item_id: "set:mep",
        title: "MEP Black Star Promos",
      }),
      makeCardRow({
        metadata: {
          category: "Pokemon",
          hp: 150,
          liveCode: "MEP",
          localId: "66",
          name: "Tyrantrum",
          setId: "mep",
          setName: "MEP Black Star Promos",
        },
        row_id: "tcgdex:mep-66:run1",
        source_item_id: "mep-66",
        title: "Tyrantrum",
      }),
    ];

    const result = await Effect.runPromise(normalizePass.execute(items, STUB_CTX));
    const card = result.find((r) => r.collection === "cards");
    expect(card).toMatchObject({ docId: "mep-66", liveCode: "MEP", localId: "66" });
  });

  it("does not collapse distinct TCGdex localIds that differ by padding", async () => {
    const items = [
      makeSetRow({
        metadata: {
          cardCount: 25,
          era: "swsh",
          liveCode: "MEP",
          name: "MEP Black Star Promos",
          paddingWidth: 3,
          releaseDate: null,
          tcgdexId: "mep",
        },
        row_id: "tcgdex:set:mep:run1",
        source_item_id: "set:mep",
        title: "MEP Black Star Promos",
      }),
      makeCardRow({
        metadata: {
          category: "Pokemon",
          liveCode: "MEP",
          localId: "66",
          name: "Tyrantrum",
          setId: "mep",
          setName: "MEP Black Star Promos",
        },
        row_id: "tcgdex:mep-66:run1",
        source_item_id: "mep-66",
        title: "Tyrantrum",
      }),
      makeCardRow({
        metadata: {
          category: "Pokemon",
          liveCode: "MEP",
          localId: "066",
          name: "Tyrantrum",
          setId: "mep",
          setName: "MEP Black Star Promos",
        },
        row_id: "tcgdex:mep-066:run1",
        source_item_id: "mep-066",
        title: "Tyrantrum",
      }),
    ];

    const result = await Effect.runPromise(normalizePass.execute(items, STUB_CTX));
    const docIds = result
      .filter((r) => r.collection === "cards")
      .map((r) => r.docId);
    expect(docIds).toEqual(["mep-66", "mep-066"]);
  });

  it("fails loudly on empty setName", async () => {
    const items = [
      makeCardRow({
        metadata: {
          category: "Pokemon",
          liveCode: "SSP",
          localId: "012",
          name: "Volcanion",
          setId: "sv08",
          setName: "",
        },
        row_id: "tcgdex:sv08-012:run1",
        source_item_id: "sv08-012",
        title: "Volcanion",
      }),
    ];

    const exit = await Effect.runPromiseExit(normalizePass.execute(items, STUB_CTX));
    expect(exit._tag).toBe("Failure");
    if (exit._tag !== "Failure") return;
    const s = JSON.stringify(exit.cause);
    expect(s).toContain("IncompleteMetadataError");
    expect(s).toContain("setName");
  });

  it("fails loudly on blank (whitespace-only) setName", async () => {
    const items = [
      makeCardRow({
        metadata: {
          category: "Pokemon",
          liveCode: "SSP",
          localId: "013",
          name: "Vulpix",
          setId: "sv08",
          setName: "   ",
        },
        row_id: "tcgdex:sv08-013:run1",
        source_item_id: "sv08-013",
        title: "Vulpix",
      }),
    ];

    const exit = await Effect.runPromiseExit(normalizePass.execute(items, STUB_CTX));
    expect(exit._tag).toBe("Failure");
    if (exit._tag !== "Failure") return;
    const s = JSON.stringify(exit.cause);
    expect(s).toContain("IncompleteMetadataError");
    expect(s).toContain("setName");
  });

  it("leaves non-numeric localIds verbatim (never zero-pads promo ids)", async () => {
    const items = [
      makeSetRowFor("SWSH", "swshp", "Sword & Shield Promos"),
      makeCardRow({
        metadata: {
          category: "Pokemon",
          liveCode: "SWSH",
          localId: "PR-SW",
          name: "Charizard V",
          setId: "swshp",
          setName: "Sword & Shield Promos",
        },
        row_id: "tcgdex:swshp-PR-SW:run1",
        source_item_id: "swshp-PR-SW",
        title: "Charizard V",
      }),
      makeCardRow({
        metadata: {
          category: "Pokemon",
          liveCode: "SWSH",
          localId: "A1",
          name: "Short Promo",
          setId: "swshp",
          setName: "Sword & Shield Promos",
        },
        row_id: "tcgdex:swshp-A1:run1",
        source_item_id: "swshp-A1",
        title: "Short Promo",
      }),
    ];

    const result = await Effect.runPromise(normalizePass.execute(items, STUB_CTX));
    const docIds = result.filter((r) => r.collection === "cards").map((r) => r.docId);
    expect(docIds).toEqual(["swshp-PR-SW", "swshp-A1"]);
  });

  it("fails loudly when unrelated sets share a liveCode", async () => {
    const items = [
      makeSetRowFor("SSP", "sv08", "Surging Sparks"),
      makeSetRowFor("SSP", "sv09", "Not Surging Sparks"),
    ];

    const exit = await Effect.runPromiseExit(normalizePass.execute(items, STUB_CTX));
    expect(exit._tag).toBe("Failure");
    if (exit._tag !== "Failure") return;
    const s = JSON.stringify(exit.cause);
    expect(s).toContain("DuplicateLiveCodeError");
    expect(s).toContain("SSP");
    expect(s).toContain("sv09");
  });

  it("fails when a new set alone in the batch collides with a catalogued set's liveCode", async () => {
    // Incremental runs only carry changed sets; sv08 (SSP) already exists in the catalog.
    const exit = await Effect.runPromiseExit(normalizePass.execute([
      makeSetRowFor("SSP", "zz99", "Impostor Sparks"),
    ], STUB_CTX));
    expect(exit._tag).toBe("Failure");
    if (exit._tag !== "Failure") return;
    const s = JSON.stringify(exit.cause);
    expect(s).toContain("DuplicateLiveCodeError");
    expect(s).toContain("sv08");
    expect(s).toContain("zz99");
  });

  it("allows a batch that re-emits a catalogued set under its own liveCode", async () => {
    const result = await Effect.runPromise(normalizePass.execute([
      makeSetRowFor("SSP", "sv08", "Surging Sparks"),
      makeSetRowFor("30C", "30th-c", "30th Anniversary Classic Collection"),
    ], STUB_CTX));
    expect(result.filter((r) => r.collection === "sets").map((r) => r.docId)).toEqual(["sv08", "30th-c"]);
  });

  it("allows a companion set named under its parent to share a liveCode", async () => {
    const result = await Effect.runPromise(normalizePass.execute([
      makeSetRowFor("30C", "30th", "30th Anniversary"),
      makeSetRowFor("30C", "30th-c", "30th Anniversary Classic Collection"),
    ], STUB_CTX));
    expect(result.filter((r) => r.collection === "sets").map((r) => r.docId)).toEqual(["30th", "30th-c"]);
  });

  it("skips rows with non-card/set content_type", async () => {
    const items = [makeCardRow({ content_type: "article" })];
    const result = await Effect.runPromise(normalizePass.execute(items, STUB_CTX));
    expect(result).toHaveLength(0);
  });
});
