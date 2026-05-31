import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { PassContext } from "../../types.js";

import { geminiCacheStubs } from "../../../test-helpers/gemini-stubs.js";
import { extractionPass } from "../pass-extraction.js";

const MOCK_LLM_RESPONSE = {
  match_metadata: {
    deck_a: "Dragapult ex",
    deck_b: "Charizard ex",
    event: "LA Regionals 2026",
    player_a: "Moffitt",
    player_b: "Phelan",
    stage: "Top 8",
  },
  turns: [
    {
      actions: [
        { detail: "searched for Dreepy", kind: "PLAY_ITEM", meta: { cardId: "sv01-181" } },
        { kind: "PLAY_POKEMON", meta: { cardId: "sv06-088" } },
      ],
      player: "Moffitt",
      turn_number: 1,
    },
  ],
};

const makeCtx = (): PassContext => ({
  llm: {
    ...geminiCacheStubs,
    generateContent: () => Effect.succeed(JSON.stringify(MOCK_LLM_RESPONSE)),
    generateJson: () => Effect.succeed(MOCK_LLM_RESPONSE),
  },
  params: {},
  passOutputs: {},
  runId: "test-run-001",
});

describe("Extraction Pass", () => {
  it("transforms raw_items transcript rows into VodExtraction rows", async () => {
    const input = [
      {
        content_type: "vod_transcript",
        metadata: { transcript: "Turn 1: Moffitt plays Nest Ball..." },
        source_item_id: "yt:video-abc",
      },
    ];

    const result = await Effect.runPromise(extractionPass.execute(input, makeCtx()));

    expect(result).toHaveLength(1);
    expect(result[0].source_item_id).toBe("yt:video-abc");
    expect(result[0].match_metadata.player_a).toBe("Moffitt");
    expect(result[0].turns).toHaveLength(1);
    expect(result[0].turns[0].actions[0].kind).toBe("PLAY_ITEM");
    expect(result[0].turns[0].actions[0].meta).toEqual({ cardId: "sv01-181" });
    expect(result[0].run_id).toBe("test-run-001");
    expect(result[0].prompt_hash).toHaveLength(64);
  });

  it("extracts transcript from transcript_text field (BQ naming)", async () => {
    const input = [
      {
        content_type: "vod_transcript",
        metadata: { transcript_text: "Turn 1: Moffitt plays Nest Ball..." },
        source_item_id: "yt:video-bq-field",
      },
    ];

    const result = await Effect.runPromise(extractionPass.execute(input, makeCtx()));

    expect(result).toHaveLength(1);
    expect(result[0].source_item_id).toBe("yt:video-bq-field");
  });

  it("extracts transcript from string-encoded JSON metadata", async () => {
    const input = [
      {
        content_type: "vod_transcript",
        metadata: JSON.stringify({ transcript_text: "Turn 1: Moffitt plays Nest Ball..." }),
        source_item_id: "yt:video-json-str",
      },
    ];

    const result = await Effect.runPromise(extractionPass.execute(input, makeCtx()));

    expect(result).toHaveLength(1);
    expect(result[0].source_item_id).toBe("yt:video-json-str");
  });

  it("returns empty array for items with no transcript", async () => {
    const input = [
      {
        content_type: "vod_transcript",
        metadata: {},
        source_item_id: "yt:no-transcript",
      },
    ];

    const result = await Effect.runPromise(extractionPass.execute(input, makeCtx()));
    expect(result).toHaveLength(0);
  });
});
