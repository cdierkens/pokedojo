import { cardDocId } from "@pokedojo/logic";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { RawItemRow } from "../../../bigquery/schema.js";
import type { GeminiServiceApi } from "../../../summarize/gemini.js";
import type { PassContext } from "../../types.js";

import { normalizePass } from "../pass-normalize.js";

// The normalize pass never touches llm; any call is a test bug.
const unusedLlm = (method: string) => () => Effect.die(new Error(`llm.${method} called by normalize pass`));
const NO_LLM: GeminiServiceApi = {
  createContextCache: unusedLlm("createContextCache"),
  deleteContextCache: unusedLlm("deleteContextCache"),
  generateContent: unusedLlm("generateContent"),
  generateJson: unusedLlm("generateJson"),
  generateWithCache: unusedLlm("generateWithCache"),
};
const STUB_CTX: PassContext = {
  llm: NO_LLM,
  params: {},
  passOutputs: {},
  runId: "test-run-1",
};

// Real TCGdex ids: Live codes and tcgdex set ids are independent identifiers.
function cardRow(liveCode: string, tcgdexId: string, localId: string): RawItemRow {
  return {
    category: "core",
    content_hash: "card",
    content_type: "card",
    ingested_at: "2025-01-01T00:00:00Z",
    metadata: {
      liveCode,
      localId,
      name: `Card ${localId}`,
      setId: tcgdexId,
      setName: `${liveCode} set`,
    },
    published_at: null,
    row_id: `card:${liveCode}-${localId}`,
    run_id: "run1",
    source: "tcgdex",
    source_item_id: `${liveCode}-${localId}`,
    tags: [],
    title: localId,
  };
}

async function docIdFor(liveCode: string, tcgdexId: string, localId: string, paddingWidth?: number): Promise<string | undefined> {
  const result = await Effect.runPromise(
    normalizePass.execute([setRow(liveCode, tcgdexId, paddingWidth), cardRow(liveCode, tcgdexId, localId)], STUB_CTX),
  );
  return result.find((r) => r.collection === "cards")?.docId;
}

function setRow(liveCode: string, tcgdexId: string, paddingWidth?: number): RawItemRow {
  return {
    category: "core",
    content_hash: "set",
    content_type: "set",
    ingested_at: "2025-01-01T00:00:00Z",
    metadata: {
      cardCount: 1,
      era: "sv",
      liveCode,
      name: `${liveCode} set`,
      ...(paddingWidth === undefined ? {} : { paddingWidth }),
      tcgdexId,
    },
    published_at: null,
    row_id: `set:${liveCode}`,
    run_id: "run1",
    source: "tcgdex",
    source_item_id: `set:${liveCode}`,
    tags: [],
    title: liveCode,
  };
}

// Pins the normalizer to the canonical identity rule in @pokedojo/logic so the
// write side and every reader agree on what a card's docId is.
describe("card-normalizer docId identity", () => {
  it("matches cardDocId for a numeric localId", async () => {
    expect(await docIdFor("MEP", "mep", "66", 3)).toBe(cardDocId("mep", "66"));
    expect(await docIdFor("MEP", "mep", "66", 3)).toBe("mep-66");
  });

  it("matches cardDocId for an already-padded localId", async () => {
    expect(await docIdFor("SSP", "sv08", "076", 3)).toBe(cardDocId("sv08", "076"));
    expect(await docIdFor("SSP", "sv08", "076", 3)).toBe("sv08-076");
  });

  it("matches cardDocId for a non-numeric promo localId", async () => {
    expect(await docIdFor("PR-SW", "swshp", "PR-SW", 3)).toBe(cardDocId("swshp", "PR-SW"));
    expect(await docIdFor("PR-SW", "swshp", "PR-SW", 3)).toBe("swshp-PR-SW");
  });

  it("ignores paddingWidth when building TCGdex ids", async () => {
    expect(await docIdFor("TK4G", "tk-hs-g", "9", 2)).toBe(cardDocId("tk-hs-g", "9"));
    expect(await docIdFor("TK4G", "tk-hs-g", "9", 2)).toBe("tk-hs-g-9");
  });

  it("keeps localId verbatim when the set row omits paddingWidth", async () => {
    expect(await docIdFor("MEW", "sv03.5", "4")).toBe(cardDocId("sv03.5", "4"));
    expect(await docIdFor("MEW", "sv03.5", "4")).toBe("sv03.5-4");
  });
});
