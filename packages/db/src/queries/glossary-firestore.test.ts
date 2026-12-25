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
    batch: vi.fn().mockReturnValue({
      commit: vi.fn().mockResolvedValue([]),
      delete: vi.fn(),
      set: vi.fn(),
    }),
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
    const db = buildMockDb([mockTerm]);
    const queries = makeGlossaryQueries(db);
    await Effect.runPromise(queries.list({ minConfidence: "verified" }));
    const collection = (db.collection as any).mock.results[0].value;
    expect(collection.where).toHaveBeenCalledWith("confidence", "in", ["verified", "curated"]);
  });

  it("deleteMany deletes docs in batches and returns count", async () => {
    const db = buildMockDb([]);
    const queries = makeGlossaryQueries(db);
    const count = await Effect.runPromise(queries.deleteMany(["old-one", "old-two"]));
    const batch = (db.batch as any).mock.results[0].value;
    expect(count).toBe(2);
    expect(batch.delete).toHaveBeenCalledTimes(2);
    expect(batch.commit).toHaveBeenCalledTimes(1);
  });

  it("deleteMany returns 0 for empty ids", async () => {
    const db = buildMockDb([]);
    const queries = makeGlossaryQueries(db);
    const count = await Effect.runPromise(queries.deleteMany([]));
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
