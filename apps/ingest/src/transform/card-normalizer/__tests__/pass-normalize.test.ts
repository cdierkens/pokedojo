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

describe("card-normalizer pass", () => {
  it("normalizes set rows into NormalizedSetDoc", async () => {
    const items = [makeSetRow()];
    const result = await Effect.runPromise(normalizePass.execute(items, STUB_CTX));

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      cardCount: 252,
      collection: "sets",
      docId: "SSP",
      era: "sv",
      liveCode: "SSP",
      name: "Surging Sparks",
      paddingWidth: 3,
      releaseDate: "2024-11-08",
      tcgdexId: "sv08",
    });
  });

  it("normalizes card rows into NormalizedCardDoc", async () => {
    const items = [makeCardRow()];
    const result = await Effect.runPromise(normalizePass.execute(items, STUB_CTX));

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      attacks: [{ cost: ["Fire", "Fire"], damage: "120", name: "Flamethrower" }],
      collection: "cards",
      docId: "SSP-076",
      hp: 180,
      liveCode: "SSP",
      localId: "076",
      name: "Charizard ex",
      regulationMark: "H",
      stage: "Stage 2",
      types: ["Fire"],
    });
    // searchTokens should include name + attack name tokens
    expect(result[0]).toHaveProperty("searchTokens", expect.arrayContaining(["charizard", "flamethrower"]));
  });

  it("builds searchTokens from effect text on Energy cards", async () => {
    const items = [makeCardRow({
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
    })];

    const result = await Effect.runPromise(normalizePass.execute(items, STUB_CTX));
    expect(result).toHaveLength(1);
    expect(result[0]).toHaveProperty("searchTokens", expect.arrayContaining(["legacy", "energy", "prize", "knocked", "fewer"]));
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
    const items = [makeCardRow({ metadata: JSON.stringify(meta) })];
    const result = await Effect.runPromise(normalizePass.execute(items, STUB_CTX));
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      collection: "cards",
      docId: "SFA-057",
      liveCode: "SFA",
      name: "Munkidori",
      regulationMark: "H",
    });
  });

  it("skips rows with non-card/set content_type", async () => {
    const items = [makeCardRow({ content_type: "article" })];
    const result = await Effect.runPromise(normalizePass.execute(items, STUB_CTX));
    expect(result).toHaveLength(0);
  });
});
