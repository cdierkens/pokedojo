import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { type BlobIO, embeddingsObjectPath, makeEmbeddingStore } from "./embedding-store.js";

function makeBlobIO(initial: Record<string, string>) {
  const objects = new Map(Object.entries(initial));
  const io: BlobIO = {
    read: (path) => Effect.succeed(objects.get(path) ?? null),
    write: (path, body) => {
      objects.set(path, body);
      return Effect.succeed(undefined);
    },
  };
  return { io, objects };
}

const existing = JSON.stringify({
  dimensions: 3,
  generatedAt: "2026-08-18T00:00:00Z",
  vectors: { "SSP-076": [1, 0, 0] },
  version: 1,
});

describe("embeddingsObjectPath", () => {
  it("is keyed by ruleset", () => {
    expect(embeddingsObjectPath("standard")).toBe("card-embeddings/standard.json");
    expect(embeddingsObjectPath("glc")).toBe("card-embeddings/glc.json");
  });
});

describe("EmbeddingStore", () => {
  it("lists ids in the blob", async () => {
    const { io } = makeBlobIO({ [embeddingsObjectPath("standard")]: existing });
    const store = makeEmbeddingStore(io);
    const ids = await Effect.runPromise(store.ids("standard"));
    expect([...ids]).toEqual(["SSP-076"]);
  });

  it("returns an empty set when the blob is missing", async () => {
    const store = makeEmbeddingStore(makeBlobIO({}).io);
    const ids = await Effect.runPromise(store.ids("standard"));
    expect(ids.size).toBe(0);
  });

  it("appends by read-merge-write, preserving existing vectors", async () => {
    const { io, objects } = makeBlobIO({ [embeddingsObjectPath("standard")]: existing });
    const store = makeEmbeddingStore(io);
    await Effect.runPromise(store.append("standard", [{ cardId: "SSP-077", vector: [0, 1, 0] }]));
    const blob = JSON.parse(objects.get(embeddingsObjectPath("standard")) ?? "{}");
    expect(Object.keys(blob.vectors).sort()).toEqual(["SSP-076", "SSP-077"]);
    expect(blob.dimensions).toBe(3);
  });

  it("creates the blob when appending to a missing ruleset", async () => {
    const { io, objects } = makeBlobIO({});
    const store = makeEmbeddingStore(io);
    await Effect.runPromise(store.append("glc", [{ cardId: "A-001", vector: [1, 2, 3] }]));
    const blob = JSON.parse(objects.get(embeddingsObjectPath("glc")) ?? "{}");
    expect(blob.dimensions).toBe(3);
    expect(blob.vectors["A-001"]).toEqual([1, 2, 3]);
  });

  it("rejects a dimension mismatch", async () => {
    const { io } = makeBlobIO({ [embeddingsObjectPath("standard")]: existing });
    const store = makeEmbeddingStore(io);
    const result = await Effect.runPromise(
      store.append("standard", [{ cardId: "X", vector: [1, 2] }]).pipe(Effect.either),
    );
    expect(result._tag).toBe("Left");
  });
});
