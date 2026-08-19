import { Duration, Effect } from "effect";
import { describe, expect, it } from "vitest";

import { makeEmbeddingIndex } from "./embedding-index.js";

const BLOB = JSON.stringify({
  dimensions: 3,
  generatedAt: "2026-08-18T00:00:00Z",
  vectors: {
    "SSP-076": [1, 0, 0],
    "SSP-077": [0, 1, 0],
    "SSP-078": [0.7, 0.7, 0],
  },
  version: 1,
});

const loadBlob = () => Effect.succeed(BLOB);

describe("EmbeddingIndex", () => {
  it("ranks by cosine similarity to the query vector", async () => {
    const index = makeEmbeddingIndex(loadBlob);
    const result = await Effect.runPromise(index.search([1, 0, 0], 2));
    expect(result[0]?.cardId).toBe("SSP-076");
    expect(result[0]?.score).toBeCloseTo(1, 10);
  });

  it("returns a vector by cardId", async () => {
    const index = makeEmbeddingIndex(loadBlob);
    const result = await Effect.runPromise(index.getVector("SSP-077"));
    expect(result).toEqual([0, 1, 0]);
  });

  it("returns null for an unknown card", async () => {
    const index = makeEmbeddingIndex(loadBlob);
    const result = await Effect.runPromise(index.getVector("NOPE-001"));
    expect(result).toBeNull();
  });

  it("reports the number of vectors", async () => {
    const index = makeEmbeddingIndex(loadBlob);
    const result = await Effect.runPromise(index.size());
    expect(result).toBe(3);
  });

  it("loads the blob only once across concurrent first access", async () => {
    let calls = 0;
    const index = makeEmbeddingIndex(() =>
      Effect.gen(function* () {
        calls += 1;
        yield* Effect.sleep(Duration.millis(10));
        return BLOB;
      }),
    );
    await Effect.runPromise(
      Effect.all([index.search([1, 0, 0], 2), index.search([1, 0, 0], 2)]),
    );
    expect(calls).toBe(1);
  });
});
