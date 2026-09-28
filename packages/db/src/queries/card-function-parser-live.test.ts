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
    expect([...(result.facets.functions ?? [])]).toEqual([{ function: "heal" }]);
    expect([...(result.facets.category ?? [])]).toEqual(["trainer"]);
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
    expect([...(result.facets.functions ?? [])]).toEqual([{ function: "heal" }]);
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
    expect(result.facets.hp).toEqual({ min: 300 });
        expect(result.facets.retreat).toBeUndefined();
    expect(result.facets.category).toBeUndefined();
    expect(result.facets.stage).toBeUndefined();
    expect(result.facets.type).toBeUndefined();
  });

  it("extracts an explicit category keyword even when the LLM misses it", async () => {
    const vertex: VertexAiService = {
      ...VERTEX_FAKE,
      generateJson: () =>
        Effect.succeed({
          attributes: {}, // LLM failed to set category
          freeTextForVector: "pokemon card draw",
          functions: [{ function: "draw" }],
          tilt: "structured",
        }),
    };
    const parser = makeCardFunctionQueryParser(vertex);
    const result = await Effect.runPromise(parser.parse("pokemon card draw"));
    expect([...(result.facets.category ?? [])]).toEqual(["pokemon"]);
    // Stripping is the engine's job — the parser hands back what the LLM said.
    expect(result.freeTextForVector).toBe("pokemon card draw");
    expect([...(result.facets.functions ?? [])]).toEqual([{ function: "draw" }]);
  });

  it("keeps the LLM's category when the query has no explicit keyword", async () => {
    const vertex: VertexAiService = {
      ...VERTEX_FAKE,
      generateJson: () =>
        Effect.succeed({
          attributes: { category: "energy" },
          freeTextForVector: "accelerate energy",
          functions: [{ function: "accel" }],
          tilt: "structured",
        }),
    };
    const parser = makeCardFunctionQueryParser(vertex);
    const result = await Effect.runPromise(parser.parse("accelerate energy"));
    expect([...(result.facets.category ?? [])]).toEqual(["energy"]);
    expect(result.freeTextForVector).toBe("accelerate energy");
  });

  it("normalizes a loose LLM category (supporter → trainer)", async () => {
    const vertex: VertexAiService = {
      ...VERTEX_FAKE,
      generateJson: () =>
        Effect.succeed({
          attributes: { category: "supporter" },
          freeTextForVector: "draw cards",
          functions: [{ function: "draw" }],
          tilt: "structured",
        }),
    };
    const parser = makeCardFunctionQueryParser(vertex);
    const result = await Effect.runPromise(parser.parse("draw cards"));
    expect([...(result.facets.category ?? [])]).toEqual(["trainer"]);
  });

  it("passes through an LLM-provided attack energy cost", async () => {
    const vertex: VertexAiService = {
      ...VERTEX_FAKE,
      generateJson: () =>
        Effect.succeed({
          attributes: { attackEnergy: "water" },
          freeTextForVector: "water attack",
          functions: [{ function: "boost" }],
          tilt: "structured",
        }),
    };
    const parser = makeCardFunctionQueryParser(vertex);
    const result = await Effect.runPromise(parser.parse("water attack"));
    expect([...(result.facets.attackEnergy ?? [])]).toEqual(["water"]);
  });

  it("strips a null attack energy cost", async () => {
    const vertex: VertexAiService = {
      ...VERTEX_FAKE,
      generateJson: () =>
        Effect.succeed({
          attributes: { attackEnergy: null },
          freeTextForVector: "big ex",
          functions: [],
          tilt: "none",
        }),
    };
    const parser = makeCardFunctionQueryParser(vertex);
    const result = await Effect.runPromise(parser.parse("big ex"));
    expect(result.facets.attackEnergy).toBeUndefined();
  });

  it("extracts a deterministic attack energy cost and drops a conflicting type", async () => {
    const vertex: VertexAiService = {
      ...VERTEX_FAKE,
      generateJson: () =>
        Effect.succeed({
          attributes: { attackEnergy: "fire", type: "water" },
          freeTextForVector: "water energy attack with retreat lock",
          functions: [{ function: "lock", target: "retreat" }],
          tilt: "structured",
        }),
    };
    const parser = makeCardFunctionQueryParser(vertex);
    const result = await Effect.runPromise(parser.parse("water energy attack with retreat lock"));
    expect([...(result.facets.attackEnergy ?? [])]).toEqual(["water"]);
    expect(result.facets.type).toBeUndefined();
  });

  it("keeps a distinct LLM type when the attack-cost cue fires", async () => {
    const vertex: VertexAiService = {
      ...VERTEX_FAKE,
      generateJson: () =>
        Effect.succeed({
          attributes: { attackEnergy: "water", type: "fire" },
          freeTextForVector: "fire pokemon with water energy attack",
          functions: [{ function: "boost" }],
          tilt: "structured",
        }),
    };
    const parser = makeCardFunctionQueryParser(vertex);
    const result = await Effect.runPromise(parser.parse("fire pokemon with water energy attack"));
    expect([...(result.facets.attackEnergy ?? [])]).toEqual(["water"]);
    expect([...(result.facets.type ?? [])]).toEqual(["fire"]);
  });

  it("hands back the attack-energy phrase for the engine to strip", async () => {
    const vertex: VertexAiService = {
      ...VERTEX_FAKE,
      generateJson: () =>
        Effect.succeed({
          attributes: { attackEnergy: "water" },
          freeTextForVector: "water energy attack with retreat lock",
          functions: [{ function: "lock", target: "retreat" }],
          tilt: "structured",
        }),
    };
    const parser = makeCardFunctionQueryParser(vertex);
    const result = await Effect.runPromise(parser.parse("water energy attack with retreat lock"));
    expect(result.freeTextForVector).toBe("water energy attack with retreat lock");
  });

  it("keeps a Pokémon type asserted alongside the attack-cost cue", async () => {
    const vertex: VertexAiService = {
      ...VERTEX_FAKE,
      generateJson: () =>
        Effect.succeed({
          attributes: { attackEnergy: "water", type: "water" },
          freeTextForVector: "water pokemon with water energy attack",
          functions: [{ function: "boost" }],
          tilt: "structured",
        }),
    };
    const parser = makeCardFunctionQueryParser(vertex);
    const result = await Effect.runPromise(parser.parse("water pokemon with water energy attack"));
    expect([...(result.facets.attackEnergy ?? [])]).toEqual(["water"]);
    expect([...(result.facets.type ?? [])]).toEqual(["water"]);
  });
});
