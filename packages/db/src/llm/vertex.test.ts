import { describe, expect, it } from "vitest";

import { EMBEDDING_DIMENSIONS, EMBEDDING_MODEL, extractVertexText, isRetryableStatus, parseEmbeddingsBatch, parseEmbeddingValues, parseJsonFenced } from "./vertex.js";

describe("extractVertexText", () => {
  it("extracts text from a generateContent response", () => {
    const json = {
      candidates: [{ content: { parts: [{ text: "hello" }] } }],
    };
    expect(extractVertexText(json)).toBe("hello");
  });

  it("returns undefined when no candidates", () => {
    expect(extractVertexText({ candidates: [] })).toBeUndefined();
  });
});

describe("parseEmbeddingValues", () => {
  it("extracts a 768-dim vector from a predict response", () => {
    const values = [0.1, 0.2, 0.3];
    const json = { predictions: [{ embeddings: { values } }] };
    expect(parseEmbeddingValues(json)).toEqual(values);
  });

  it("returns undefined when predictions missing", () => {
    expect(parseEmbeddingValues({})).toBeUndefined();
  });
});

describe("parseJsonFenced", () => {
  it("strips markdown fences", () => {
    expect(parseJsonFenced('```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });
});

describe("isRetryableStatus", () => {
  it("retries quota and unavailable statuses", () => {
    expect(isRetryableStatus(429)).toBe(true);
    expect(isRetryableStatus(503)).toBe(true);
  });

  it("does not retry other statuses or missing status", () => {
    expect(isRetryableStatus(500)).toBe(false);
    expect(isRetryableStatus(400)).toBe(false);
    expect(isRetryableStatus(undefined)).toBe(false);
  });
});

describe("embeddings", () => {
  it("exposes the embedding model config", () => {
    expect(EMBEDDING_MODEL).toBe("text-embedding-005");
    expect(EMBEDDING_DIMENSIONS).toBe(768);
  });

  it("parses a batch predict response", () => {
    const json = {
      predictions: [
        { embeddings: { values: [0.1, 0.2] } },
        { embeddings: { values: [0.3, 0.4] } },
      ],
    };
    expect(parseEmbeddingsBatch(json)).toEqual([[0.1, 0.2], [0.3, 0.4]]);
  });

  it("returns undefined for a malformed batch response", () => {
    expect(parseEmbeddingsBatch({ predictions: "nope" })).toBeUndefined();
  });
});
