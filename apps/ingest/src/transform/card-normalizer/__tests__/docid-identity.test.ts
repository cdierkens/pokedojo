import { cardDocId, DEFAULT_PADDING_WIDTH } from "@pokedojo/logic";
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

function cardRow(liveCode: string, localId: string): RawItemRow {
  return {
    category: "core",
    content_hash: "card",
    content_type: "card",
    ingested_at: "2025-01-01T00:00:00Z",
    metadata: {
      liveCode,
      localId,
      name: `Card ${localId}`,
      setId: liveCode.toLowerCase(),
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

async function docIdFor(liveCode: string, localId: string, paddingWidth?: number): Promise<string | undefined> {
  const result = await Effect.runPromise(
    normalizePass.execute([setRow(liveCode, paddingWidth), cardRow(liveCode, localId)], STUB_CTX),
  );
  return result.find((r) => r.collection === "cards")?.docId;
}

function setRow(liveCode: string, paddingWidth?: number): RawItemRow {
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
      tcgdexId: liveCode.toLowerCase(),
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
    expect(await docIdFor("MEP", "66", 3)).toBe(cardDocId("MEP", "66", 3));
    expect(await docIdFor("MEP", "66", 3)).toBe("MEP-066");
  });

  it("matches cardDocId for an already-padded localId", async () => {
    expect(await docIdFor("SSP", "076", 3)).toBe(cardDocId("SSP", "076", 3));
    expect(await docIdFor("SSP", "076", 3)).toBe("SSP-076");
  });

  it("matches cardDocId for a non-numeric promo localId", async () => {
    expect(await docIdFor("SWSH", "PR-SW", 3)).toBe(cardDocId("SWSH", "PR-SW", 3));
    expect(await docIdFor("SWSH", "PR-SW", 3)).toBe("SWSH-PR-SW");
  });

  it("honors a non-default set paddingWidth", async () => {
    expect(await docIdFor("TK4G", "9", 2)).toBe(cardDocId("TK4G", "9", 2));
    expect(await docIdFor("TK4G", "9", 2)).toBe("TK4G-09");
  });

  it("falls back to DEFAULT_PADDING_WIDTH when the set row omits paddingWidth", async () => {
    expect(await docIdFor("MEW", "4")).toBe(cardDocId("MEW", "4", DEFAULT_PADDING_WIDTH));
    expect(await docIdFor("MEW", "4")).toBe("MEW-004");
  });
});
