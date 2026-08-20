import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { VertexAiService } from "../llm/vertex.js";

import { makeCardFunctionQueryParser } from "./card-function-parser-live.js";

const VERTEX_FAKE: VertexAiService = {
  embedBatch: () => Effect.succeed([]),
  embedText: () => Effect.succeed([]),
  generateContent: () => Effect.succeed(""),
  generateJson: () =>
    Effect.succeed({
      attributes: { category: "trainer" },
      freeTextForVector: "heal a big ex pokemon",
      functions: [{ function: "heal" }],
      tilt: "structured",
    }),
};

describe("CardFunctionQueryParser", () => {
  it("parses free text into a structured query", async () => {
    const parser = makeCardFunctionQueryParser(VERTEX_FAKE);
    const result = await Effect.runPromise(parser.parse("what heals a big ex"));
    expect(result.functions).toEqual([{ function: "heal" }]);
    expect(result.attributes.category).toBe("trainer");
    expect(result.tilt).toBe("structured");
  });

  it("drops unknown function verbs from the LLM output", async () => {
    const vertex: VertexAiService = {
      ...VERTEX_FAKE,
      generateJson: () =>
        Effect.succeed({
          attributes: {},
          freeTextForVector: "heal",
          functions: [{ function: "heal" }, { function: "not-a-verb" }],
          tilt: "none",
        }),
    };
    const parser = makeCardFunctionQueryParser(vertex);
    const result = await Effect.runPromise(parser.parse("heal"));
    expect(result.functions).toEqual([{ function: "heal" }]);
  });

  it("accepts null bounds and null attributes, stripping them", async () => {
    const vertex: VertexAiService = {
      ...VERTEX_FAKE,
      generateJson: () =>
        Effect.succeed({
          attributes: { category: null, hpMax: null, hpMin: 300, retreatMax: null, stage: null, type: null },
          freeTextForVector: "big ex",
          functions: [],
          tilt: "none",
        }),
    };
    const parser = makeCardFunctionQueryParser(vertex);
    const result = await Effect.runPromise(parser.parse("big ex"));
    expect(result.attributes.hpMin).toBe(300);
    expect(result.attributes.hpMax).toBeUndefined();
    expect(result.attributes.retreatMax).toBeUndefined();
    expect(result.attributes.category).toBeUndefined();
    expect(result.attributes.stage).toBeUndefined();
    expect(result.attributes.type).toBeUndefined();
  });
});
