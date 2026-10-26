import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { type IndexerDeps, runCardFunctionIndexer } from "./card-function-indexer.js";

function makeDeps(over: Partial<IndexerDeps> = {}) {
  const classified: string[] = [];
  const embedded: { cardId: string; vector: readonly number[] }[] = [];
  const reports: unknown[] = [];
  const deps: IndexerDeps = {
    appendEmbeddings: (rows) => {
      embedded.push(...rows);
      return Effect.succeed(undefined);
    },
    classify: (id) => {
      classified.push(id);
      return Effect.succeed([]);
    },
    embedTexts: (texts) => Effect.succeed(texts.map(() => [1, 0, 0])),
    // "OLD" is rotated out: present in both stores but not legal.
    listClassifiedIds: () => Effect.succeed(new Set(["A", "OLD"])),
    listEmbeddedIds: () => Effect.succeed(new Set(["A", "B", "OLD"])),
    listLegalCards: () =>
      Effect.succeed([
        { abilities: null, attacks: null, category: "Trainer", docId: "A", effect: "x", name: "A", stage: null },
        { abilities: null, attacks: null, category: "Trainer", docId: "B", effect: "y", name: "B", stage: null },
        { abilities: null, attacks: null, category: "Trainer", docId: "C", effect: "z", name: "C", stage: null },
      ]),
    lowConfidenceCount: (legalIds) => Effect.succeed(legalIds.has("OLD") ? 99 : 4),
    writeReport: (report) => {
      reports.push(report);
      return Effect.succeed(undefined);
    },
    zeroEntryCount: (legalIds) => Effect.succeed(legalIds.has("OLD") ? 99 : 1),
    ...over,
  };
  return { classified, deps, embedded, reports };
}

describe("runCardFunctionIndexer", () => {
  it("classifies and embeds only the gaps and writes a report", async () => {
    const { classified, deps, embedded, reports } = makeDeps();

    const report = await Effect.runPromise(runCardFunctionIndexer("standard", deps));

    expect(classified).toEqual(["B", "C"]);
    expect(embedded.map((e) => e.cardId)).toEqual(["C"]);
    expect(report.classified).toEqual({ added: 2, before: 1, failed: [] });
    expect(report.embedded).toEqual({ added: 1, before: 2, failed: [] });
    expect(report.legalCount).toBe(3);
    expect(report.lowConfidence).toBe(4);
    expect(report.ruleset).toBe("standard");
    expect(report.zeroEntryClassified).toBe(1);
    expect(reports).toHaveLength(1);
  });

  it("records per-card classification failures without aborting", async () => {
    const { deps } = makeDeps({
      classify: (id) => (id === "B" ? Effect.fail(new Error("boom")) : Effect.succeed([])),
    });

    const report = await Effect.runPromise(runCardFunctionIndexer("standard", deps));

    expect(report.classified.failed).toEqual(["B"]);
    expect(report.classified.added).toBe(1);
  });

  it("marks a whole embed batch failed when the embedder fails", async () => {
    const { deps, embedded } = makeDeps({ embedTexts: () => Effect.fail(new Error("vertex down")) });

    const report = await Effect.runPromise(runCardFunctionIndexer("standard", deps));

    expect(report.embedded.failed).toEqual(["C"]);
    expect(embedded).toEqual([]);
  });

  it("fails fast for an unpopulated ruleset", async () => {
    const { deps } = makeDeps();
    const result = await Effect.runPromise(runCardFunctionIndexer("glc", deps).pipe(Effect.either));
    expect(result._tag).toBe("Left");
  });

  it("fails fast for Unlimited because its pool is not populated", async () => {
    const { deps } = makeDeps();
    const result = await Effect.runPromise(runCardFunctionIndexer("unlimited", deps).pipe(Effect.either));
    expect(result._tag).toBe("Left");
  });
});
