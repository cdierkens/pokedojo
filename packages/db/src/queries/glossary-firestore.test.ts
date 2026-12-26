/* eslint-disable @typescript-eslint/consistent-type-assertions, @typescript-eslint/no-explicit-any -- Firestore SDK mocks require type assertions */
import type { GlossaryDoc } from "@pokedojo/types";

import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";

import { makeGlossaryQueries } from "./glossary-firestore.js";

const mockTerm: GlossaryDoc = {
  aliases: ["gust"],
  categories: ["mechanic", "slang"],
  confidence: "verified",
  contentMode: "plain",
  createdAt: "2026-06-02T00:00:00Z",
  definition: "Forcing switch.",
  frequency: 10,
  id: "gusting",
  lastRefinedAt: "2026-06-02T00:00:00Z",
  name: "Gusting",
  related: [],
  sourceRefs: [],
  usageContexts: [],
  weight: 0.5,
};

function buildMockDb(docs: Record<string, unknown>[]) {
  const mockDocs = docs.map((d) => ({
    data: () => d,
    exists: true,
    id: (d as any).id ?? "unknown",
  }));

  const mockQuery = {
    get: vi.fn().mockResolvedValue({ docs: mockDocs, empty: mockDocs.length === 0 }),
    limit: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
  };

  const mockDocRef = {
    get: vi.fn().mockResolvedValue(mockDocs[0] ?? { data: () => undefined, exists: false }),
    set: vi.fn().mockResolvedValue({}),
  };

  const mockCollection = {
    doc: vi.fn().mockReturnValue(mockDocRef),
    get: vi.fn().mockResolvedValue({ docs: mockDocs, empty: mockDocs.length === 0 }),
    limit: vi.fn().mockReturnValue(mockQuery),
    orderBy: vi.fn().mockReturnValue(mockQuery),
    where: vi.fn().mockReturnValue(mockQuery),
  };

  return {
    batch: vi.fn().mockImplementation(() => ({
      commit: vi.fn().mockResolvedValue([]),
      delete: vi.fn(),
      set: vi.fn(),
    })),
    collection: vi.fn().mockReturnValue(mockCollection),
  } as unknown as FirebaseFirestore.Firestore;
}

describe("makeGlossaryQueries", () => {
  it("getById returns a term when it exists", async () => {
    const db = buildMockDb([mockTerm]);
    const queries = makeGlossaryQueries(db);
    const result = await Effect.runPromise(queries.getById("gusting"));
    expect(result.id).toBe("gusting");
    expect(result.categories).toEqual(["mechanic", "slang"]);
  });

  it("getById fails with GlossaryNotFoundError for missing term", async () => {
    const mockDocRef = { get: vi.fn().mockResolvedValue({ data: () => undefined, exists: false }) };
    const mockCollection = { doc: vi.fn().mockReturnValue(mockDocRef) };
    const db = { collection: vi.fn().mockReturnValue(mockCollection) } as unknown as FirebaseFirestore.Firestore;
    const queries = makeGlossaryQueries(db);
    const result = await Effect.runPromiseExit(queries.getById("nonexistent"));
    expect(result._tag).toBe("Failure");
  });

  it("getById fails with a typed FirestoreDecodeError for a malformed term instead of throwing", async () => {
    const mockDocRef = { get: vi.fn().mockResolvedValue({ data: () => ({ id: "gusting" }), exists: true }) };
    const mockCollection = { doc: vi.fn().mockReturnValue(mockDocRef) };
    const db = { collection: vi.fn().mockReturnValue(mockCollection) } as unknown as FirebaseFirestore.Firestore;
    const queries = makeGlossaryQueries(db);
    const exit = await Effect.runPromiseExit(queries.getById("gusting"));
    expect(exit._tag).toBe("Failure");
    if (exit._tag !== "Failure") return;
    expect(exit.cause._tag).toBe("Fail");
    if (exit.cause._tag !== "Fail") return;
    expect(exit.cause.error).toMatchObject({ _tag: "FirestoreDecodeError", docId: "gusting" });
  });

  it("upsert writes a document", async () => {
    const db = buildMockDb([]);
    const queries = makeGlossaryQueries(db);
    await Effect.runPromise(queries.upsert(mockTerm));
    const collection = (db.collection as any).mock.results[0].value;
    expect(collection.doc).toHaveBeenCalledWith("gusting");
  });

  it("batchUpsert returns count of written docs", async () => {
    const db = buildMockDb([]);
    const queries = makeGlossaryQueries(db);
    const count = await Effect.runPromise(queries.batchUpsert([mockTerm]));
    expect(count).toBe(1);
  });

  it("list calls collection with orderBy weight", async () => {
    const db = buildMockDb([mockTerm]);
    const queries = makeGlossaryQueries(db);
    const results = await Effect.runPromise(queries.list());
    expect(results).toHaveLength(1);
    expect(results[0].id).toBe("gusting");
  });

  it("list applies minConfidence as an inclusive confidence filter", async () => {
    const mockDocs = [
      { data: () => mockTerm, exists: true, id: "gusting" },
      { data: () => ({ ...mockTerm, confidence: "draft", id: "draft" }), exists: true, id: "draft" },
    ];
    const filteredDocs = [{ data: () => mockTerm, exists: true, id: "gusting" }];
    const mockQuery = {
      get: vi.fn().mockResolvedValue({ docs: filteredDocs, empty: false }),
      where: vi.fn().mockReturnThis(),
    };
    const mockCollection = {
      get: vi.fn().mockResolvedValue({ docs: mockDocs, empty: false }),
      where: vi.fn().mockReturnValue(mockQuery),
    };
    const db = {
      collection: vi.fn().mockReturnValue(mockCollection),
    } as unknown as FirebaseFirestore.Firestore;
    const queries = makeGlossaryQueries(db);

    const results = await Effect.runPromise(queries.list({ minConfidence: "verified" }));

    expect(mockCollection.where).toHaveBeenCalledWith("confidence", "in", ["verified", "curated"]);
    expect(mockQuery.get).toHaveBeenCalled();
    expect(results.map((r) => r.id)).toEqual(["gusting"]);
  });

  it("listSummaries returns raw ids and confidence including undecodable docs", async () => {
    const malformed = { confidence: "curated", id: "legacy" };
    const mockDocs = [
      {
        data: () => mockTerm,
        exists: true,
        get: (field: string) => (mockTerm as Record<string, unknown>)[field],
        id: "gusting",
      },
      {
        data: () => malformed,
        exists: true,
        get: (field: string) => malformed[field as "confidence" | "id"],
        id: "legacy",
      },
    ];
    const mockCollection = {
      get: vi.fn().mockResolvedValue({ docs: mockDocs, empty: false }),
    };
    const db = {
      collection: vi.fn().mockReturnValue(mockCollection),
    } as unknown as FirebaseFirestore.Firestore;
    const queries = makeGlossaryQueries(db);

    const summaries = await Effect.runPromise(queries.listSummaries());

    expect(summaries).toEqual([
      { confidence: "verified", id: "gusting" },
      { confidence: "curated", id: "legacy" },
    ]);
  });

  it("deleteMany deletes docs in batches and returns count", async () => {
    const db = buildMockDb([]);
    const queries = makeGlossaryQueries(db);
    const count = await Effect.runPromise(queries.deleteMany(["old-one", "old-two"]));
    const collection = (db.collection as any).mock.results[0].value;
    const batch = (db.batch as any).mock.results[0].value;
    expect(count).toBe(2);
    expect(collection.doc).toHaveBeenCalledWith("old-one");
    expect(collection.doc).toHaveBeenCalledWith("old-two");
    expect(batch.delete).toHaveBeenCalledTimes(2);
    expect(batch.commit).toHaveBeenCalledTimes(1);
  });

  it("deleteMany splits more than 500 ids into two batches", async () => {
    const db = buildMockDb([]);
    const queries = makeGlossaryQueries(db);
    const ids = Array.from({ length: 501 }, (_, index) => `term-${index}`);

    const count = await Effect.runPromise(queries.deleteMany(ids));

    expect(count).toBe(501);
    expect(db.batch).toHaveBeenCalledTimes(2);
    const firstBatch = (db.batch as any).mock.results[0].value;
    const secondBatch = (db.batch as any).mock.results[1].value;
    expect(firstBatch.delete).toHaveBeenCalledTimes(500);
    expect(secondBatch.delete).toHaveBeenCalledTimes(1);
    expect(firstBatch.commit).toHaveBeenCalledTimes(1);
    expect(secondBatch.commit).toHaveBeenCalledTimes(1);
  });

  it("deleteMany classifies commit failures", async () => {
    const batch = {
      commit: vi.fn().mockRejectedValue(new Error("write down")),
      delete: vi.fn(),
    };
    const db = {
      batch: vi.fn().mockReturnValue(batch),
      collection: vi.fn().mockReturnValue({ doc: vi.fn() }),
    } as unknown as FirebaseFirestore.Firestore;
    const queries = makeGlossaryQueries(db);

    const exit = await Effect.runPromiseExit(queries.deleteMany(["old-one"]));

    expect(exit._tag).toBe("Failure");
    if (exit._tag !== "Failure") return;
    expect(exit.cause._tag).toBe("Fail");
    if (exit.cause._tag !== "Fail") return;
    expect(exit.cause.error).toMatchObject({
      _tag: "FirestoreUnknownError",
      operation: "glossary.deleteMany",
    });
  });

  it("deleteMany returns 0 for empty ids", async () => {
    const db = buildMockDb([]);
    const queries = makeGlossaryQueries(db);
    const count = await Effect.runPromise(queries.deleteMany([]));
    expect(count).toBe(0);
    expect(db.batch).not.toHaveBeenCalled();
  });

  it("patchMetadataMany merges only metadata fields for each entry", async () => {
    const db = buildMockDb([]);
    const queries = makeGlossaryQueries(db);
    const firstMetadata = {
      createdAt: "2026-06-03T00:00:00.000Z",
      frequency: 2,
      lastRefinedAt: "2026-06-03T00:00:00.000Z",
      sourceRefs: [],
      usageContexts: ["ctx-one"],
    };
    const secondMetadata = {
      createdAt: "2026-06-04T00:00:00.000Z",
      frequency: 7,
      lastRefinedAt: "2026-06-04T00:00:00.000Z",
      sourceRefs: [],
      usageContexts: ["ctx-two"],
    };

    const count = await Effect.runPromise(
      queries.patchMetadataMany([
        { id: "gusting", metadata: firstMetadata },
        { id: "second-doc", metadata: secondMetadata },
      ]),
    );

    const collection = (db.collection as any).mock.results[0].value;
    const batch = (db.batch as any).mock.results[0].value;
    expect(count).toBe(2);
    expect(collection.doc).toHaveBeenCalledWith("gusting");
    expect(collection.doc).toHaveBeenCalledWith("second-doc");
    expect(batch.set).toHaveBeenCalledTimes(2);
    expect(batch.set.mock.calls[0][1]).toEqual(firstMetadata);
    expect(batch.set.mock.calls[1][1]).toEqual(secondMetadata);
    expect(batch.set.mock.calls[0][2]).toEqual({ merge: true });
    expect(batch.set.mock.calls[1][2]).toEqual({ merge: true });
    expect(batch.commit).toHaveBeenCalledTimes(1);
  });

  it("patchMetadataMany splits more than 500 entries into two batches", async () => {
    const db = buildMockDb([]);
    const queries = makeGlossaryQueries(db);
    const entries = Array.from({ length: 501 }, (_, index) => ({
      id: `term-${index}`,
      metadata: {
        createdAt: "2026-06-03T00:00:00.000Z",
        frequency: index,
        lastRefinedAt: "2026-06-03T00:00:00.000Z",
        sourceRefs: [],
        usageContexts: [`ctx-${index}`],
      },
    }));

    const count = await Effect.runPromise(queries.patchMetadataMany(entries));

    expect(count).toBe(501);
    expect(db.batch).toHaveBeenCalledTimes(2);
    const collection = (db.collection as any).mock.results[0].value;
    const firstBatch = (db.batch as any).mock.results[0].value;
    const secondBatch = (db.batch as any).mock.results[1].value;
    expect(collection.doc).toHaveBeenCalledWith("term-0");
    expect(collection.doc).toHaveBeenCalledWith("term-500");
    expect(firstBatch.set).toHaveBeenCalledTimes(500);
    expect(secondBatch.set).toHaveBeenCalledTimes(1);
    expect(secondBatch.set.mock.calls[0][1]).toEqual(entries[500].metadata);
    expect(firstBatch.commit).toHaveBeenCalledTimes(1);
    expect(secondBatch.commit).toHaveBeenCalledTimes(1);
  });

  it("patchMetadataMany classifies commit failures", async () => {
    const batch = {
      commit: vi.fn().mockRejectedValue(new Error("write down")),
      set: vi.fn(),
    };
    const db = {
      batch: vi.fn().mockReturnValue(batch),
      collection: vi.fn().mockReturnValue({ doc: vi.fn().mockReturnValue({}) }),
    } as unknown as FirebaseFirestore.Firestore;
    const queries = makeGlossaryQueries(db);
    const metadata = {
      createdAt: "2026-06-03T00:00:00.000Z",
      frequency: 1,
      lastRefinedAt: "2026-06-03T00:00:00.000Z",
      sourceRefs: [],
      usageContexts: [],
    };

    const exit = await Effect.runPromiseExit(
      queries.patchMetadataMany([{ id: "gusting", metadata }]),
    );

    expect(exit._tag).toBe("Failure");
    if (exit._tag !== "Failure") return;
    expect(exit.cause._tag).toBe("Fail");
    if (exit.cause._tag !== "Fail") return;
    expect(exit.cause.error).toMatchObject({
      _tag: "FirestoreUnknownError",
      operation: "glossary.patchMetadataMany",
    });
  });

  it("patchMetadataMany returns 0 for empty entries", async () => {
    const db = buildMockDb([]);
    const queries = makeGlossaryQueries(db);
    const count = await Effect.runPromise(queries.patchMetadataMany([]));
    expect(count).toBe(0);
    expect(db.batch).not.toHaveBeenCalled();
  });

  it("list drops an undecodable term instead of throwing", async () => {
    const db = buildMockDb([mockTerm, { id: "broken" }]);
    const queries = makeGlossaryQueries(db);
    const results = await Effect.runPromise(queries.list());
    expect(results.map((r) => r.id)).toEqual(["gusting"]);
  });

  it("search filters by query text", async () => {
    const mockDocs = [{ data: () => mockTerm, exists: true, id: "gusting" }];
    const mockQuery = {
      get: vi.fn().mockResolvedValue({ docs: mockDocs, empty: false }),
      where: vi.fn().mockReturnThis(),
    };
    const mockCollection = {
      get: vi.fn().mockResolvedValue({ docs: mockDocs, empty: false }),
      where: vi.fn().mockReturnValue(mockQuery),
    };
    const db = {
      collection: vi.fn().mockReturnValue(mockCollection),
    } as unknown as FirebaseFirestore.Firestore;
    const queries = makeGlossaryQueries(db);
    const results = await Effect.runPromise(queries.search("gust"));
    expect(results.length).toBeGreaterThanOrEqual(1);
  });

  it("search drops an undecodable term instead of throwing", async () => {
    const mockDocs = [
      { data: () => mockTerm, exists: true, id: "gusting" },
      { data: () => ({ id: "broken" }), exists: true, id: "broken" },
    ];
    const mockQuery = {
      get: vi.fn().mockResolvedValue({ docs: mockDocs, empty: false }),
      where: vi.fn().mockReturnThis(),
    };
    const mockCollection = {
      get: vi.fn().mockResolvedValue({ docs: mockDocs, empty: false }),
      where: vi.fn().mockReturnValue(mockQuery),
    };
    const db = {
      collection: vi.fn().mockReturnValue(mockCollection),
    } as unknown as FirebaseFirestore.Firestore;
    const queries = makeGlossaryQueries(db);
    const results = await Effect.runPromise(queries.search("gust"));
    expect(results.map((r) => r.id)).toEqual(["gusting"]);
  });
});
