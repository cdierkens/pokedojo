import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { PassContext } from "../../types.js";

import { geminiCacheStubs } from "../../../test-helpers/gemini-stubs.js";
import { glossaryExtractionPass } from "../pass-extraction.js";

const MOCK_LLM_RESPONSE = {
  terms: [
    {
      aliases: ["gust", "gusted"],
      category: "mechanic",
      definition: "Forcing opponent's benched Pokémon into the active position",
      term: "gusting",
      usageContext: "He gusted up the Pidgeot for game",
    },
    {
      aliases: [],
      category: "slang",
      definition: "Having a completely unplayable hand",
      term: "brick",
      usageContext: "I bricked so hard that turn",
    },
  ],
};

function makeCtx(response: unknown = MOCK_LLM_RESPONSE): PassContext {
  return {
    llm: {
      ...geminiCacheStubs,
      generateContent: () => Effect.succeed(JSON.stringify(response)),
      generateJson: () => Effect.succeed(response),
    },
    params: {},
    passOutputs: {},
    runId: "test-run-glossary",
  };
}

describe("glossaryExtractionPass", () => {
  it("extracts terms from vod_transcript items", async () => {
    const input = [
      {
        content_type: "vod_transcript",
        metadata: { transcript_text: "Turn 1: He gusted up the Pidgeot..." },
        source: "youtube",
        source_item_id: "yt:video-abc",
        title: "Pro Match",
      },
    ];

    const result = await Effect.runPromise(glossaryExtractionPass.execute(input, makeCtx()));

    expect(result).toHaveLength(1);
    expect(result[0].source_item_id).toBe("yt:video-abc");
    expect(result[0].terms).toHaveLength(2);
    expect(result[0].terms[0].term).toBe("gusting");
    expect(result[0].terms[1].term).toBe("brick");
  });

  it("skips items with no extractable text", async () => {
    const input = [
      {
        content_type: "deck_list",
        metadata: { cards: [] },
        source: "limitless",
        source_item_id: "lim:deck-1",
        title: "Deck",
      },
    ];

    const result = await Effect.runPromise(glossaryExtractionPass.execute(input, makeCtx()));
    expect(result).toHaveLength(0);
  });

  it("extracts from article content type", async () => {
    const input = [
      {
        content_type: "article",
        metadata: { body_text: "Prize mapping is a critical strategy..." },
        source: "pokebeach",
        source_item_id: "pb:article-1",
        title: "Strategy Guide",
      },
    ];

    const result = await Effect.runPromise(glossaryExtractionPass.execute(input, makeCtx()));
    expect(result).toHaveLength(1);
    expect(result[0].source).toBe("pokebeach");
  });

  it("handles LLM returning empty terms array", async () => {
    const input = [
      {
        content_type: "tweet",
        metadata: { fullText: "Just a normal tweet" },
        source: "twitter",
        source_item_id: "tw:1234",
        title: "",
      },
    ];

    const result = await Effect.runPromise(
      glossaryExtractionPass.execute(input, makeCtx({ terms: [] })),
    );
    expect(result).toHaveLength(1);
    expect(result[0].terms).toHaveLength(0);
  });

  it("processes multiple items in sequence", async () => {
    const input = [
      {
        content_type: "post",
        metadata: { selftext: "How do I counter gusting?" },
        source: "reddit",
        source_item_id: "rd:post-1",
        title: "Help",
      },
      {
        content_type: "article",
        metadata: { body_text: "The meta revolves around..." },
        source: "pokebeach",
        source_item_id: "pb:art-2",
        title: "Meta Report",
      },
    ];

    const result = await Effect.runPromise(glossaryExtractionPass.execute(input, makeCtx()));
    expect(result).toHaveLength(2);
    expect(result[0].source_item_id).toBe("rd:post-1");
    expect(result[1].source_item_id).toBe("pb:art-2");
  });
});
