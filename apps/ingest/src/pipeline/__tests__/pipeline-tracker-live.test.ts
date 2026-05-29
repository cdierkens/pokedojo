import type { IngestFirestoreClient } from "@pokedojo/ingest-framework";

import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { PipelineRunTrackerLive } from "../pipeline-tracker-live.js";

// ---------------------------------------------------------------------------
// In-memory Firestore fake
// ---------------------------------------------------------------------------

interface FakeDoc {
  data: Record<string, unknown>;
  id: string;
}

/**
 * Minimal in-memory Firestore that satisfies IngestFirestoreClient.
 * Stores docs as a flat map keyed by path (e.g. "ingest_runs/run-1/units/unit-1").
 */
function makeFakeFirestore(): { client: IngestFirestoreClient; docs: Map<string, FakeDoc> } {
  const docs = new Map<string, FakeDoc>();

  const makeDocRef = (path: string) => ({
    collection: (sub: string) => makeCollectionRef(`${path}/${sub}`),
    get: async () => {
      const doc = docs.get(path);
      return {
        data: () => doc?.data ?? {},
        exists: doc != null,
        id: path.split("/").pop() ?? "",
      };
    },
    id: path.split("/").pop() ?? "",
    path,
  });

  const makeCollectionRef = (basePath: string) => ({
    doc: (id: string) => makeDocRef(`${basePath}/${id}`),
    get: async () => {
      const results: { data: () => Record<string, unknown>; id: string }[] = [];
      for (const [key, val] of docs) {
        if (key.startsWith(basePath + "/") && key.split("/").length === basePath.split("/").length + 1) {
          results.push({ data: () => val.data, id: val.id });
        }
      }
      return { docs: results, empty: results.length === 0 };
    },
    where: (_field: string, _op: string, _value: unknown) => ({
      get: async () => {
        const results: { data: () => Record<string, unknown>; id: string }[] = [];
        for (const [key, val] of docs) {
          if (key.startsWith(basePath + "/")) {
            const fieldVal = val.data[_field];
            if (_op === "==" && fieldVal === _value) {
              results.push({ data: () => val.data, id: val.id });
            }
          }
        }
        return { docs: results, empty: results.length === 0 };
      },
      where: (_f2: string, _o2: string, _v2: unknown) => ({
        get: async () => ({ docs: [], empty: true }),
      }),
    }),
  });

  const client: IngestFirestoreClient = {
    db: {
      batch: () => {
        const ops: (() => void)[] = [];
        return {
          commit: async () => { ops.forEach((op) => op()); },
          set: (ref: { path: string }, data: Record<string, unknown>) => {
            ops.push(() => docs.set(ref.path, { data, id: ref.path.split("/").pop() ?? "" }));
          },
          update: (ref: { path: string }, data: Record<string, unknown>) => {
            ops.push(() => {
              const existing = docs.get(ref.path);
              if (existing) {
                docs.set(ref.path, { data: { ...existing.data, ...data }, id: existing.id });
              }
            });
          },
        };
      },
      collection: (path: string) => makeCollectionRef(path),
      runTransaction: async (fn) => {
        const tx = {
          get: async (ref: { path: string }) => {
            const doc = docs.get(ref.path);
            return {
              data: () => doc?.data ?? {},
              exists: doc != null,
              id: ref.path.split("/").pop() ?? "",
            };
          },
          set: (ref: { path: string }, data: Record<string, unknown>) => {
            docs.set(ref.path, { data, id: ref.path.split("/").pop() ?? "" });
          },
          update: (ref: { path: string }, data: Record<string, unknown>) => {
            const existing = docs.get(ref.path);
            if (existing) {
              docs.set(ref.path, { data: { ...existing.data, ...data }, id: existing.id });
            }
          },
        };
        return fn(tx);
      },
    },
  };

  return { client, docs };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("PipelineRunTrackerLive", () => {
  describe("createPipelineRun", () => {
    it("creates a run doc and pass-0 unit docs for each item", async () => {
      const { client, docs } = makeFakeFirestore();
      const tracker = PipelineRunTrackerLive(client);

      await Effect.runPromise(
        tracker.createPipelineRun({
          itemIds: ["video-1", "video-2"],
          pipeline: "decision-trainer",
          runId: "run-abc",
        }),
      );

      // Run doc should exist
      const runDoc = docs.get("ingest_runs/run-abc");
      expect(runDoc).toBeDefined();
      expect(runDoc?.data.pipeline).toBe("decision-trainer");
      expect(runDoc?.data.status).toBe("running");
      expect(runDoc?.data.unitsCreated).toBe(2);
      expect(runDoc?.data.unitsTerminal).toBe(0);

      // Pass-0 units should exist
      const unit1 = docs.get("ingest_runs/run-abc/units/run-abc:pass-0:video-1");
      expect(unit1).toBeDefined();
      expect(unit1?.data.status).toBe("pending");
      expect(unit1?.data.passIndex).toBe(0);
      expect(unit1?.data.itemId).toBe("video-1");

      const unit2 = docs.get("ingest_runs/run-abc/units/run-abc:pass-0:video-2");
      expect(unit2).toBeDefined();
      expect(unit2?.data.status).toBe("pending");
    });
  });

  describe("completeUnitAndChain", () => {
    it("marks unit succeeded, creates child unit, increments counters", async () => {
      const { client, docs } = makeFakeFirestore();
      const tracker = PipelineRunTrackerLive(client);

      // Setup: create a run with 1 item
      await Effect.runPromise(
        tracker.createPipelineRun({
          itemIds: ["video-1"],
          pipeline: "decision-trainer",
          runId: "run-abc",
        }),
      );

      const result = await Effect.runPromise(
        tracker.completeUnitAndChain({
          childUnitId: "run-abc:pass-1:video-1",
          runId: "run-abc",
          unitId: "run-abc:pass-0:video-1",
        }),
      );

      // Unit should be marked succeeded
      const unit = docs.get("ingest_runs/run-abc/units/run-abc:pass-0:video-1");
      expect(unit?.data.status).toBe("succeeded");

      // Child unit should be created
      const child = docs.get("ingest_runs/run-abc/units/run-abc:pass-1:video-1");
      expect(child).toBeDefined();
      expect(child?.data.status).toBe("pending");
      expect(child?.data.passIndex).toBe(1);

      // Run counters: unitsTerminal +1, unitsCreated +1 (child)
      const runDoc = docs.get("ingest_runs/run-abc");
      expect(runDoc?.data.unitsCreated).toBe(2); // 1 original + 1 child
      expect(runDoc?.data.unitsTerminal).toBe(1);

      // Not yet complete (1 terminal, 2 created)
      expect(result.isRunComplete).toBe(false);
      expect(result.hasFailures).toBe(false);
    });

    it("final pass (no child): marks complete when all terminal", async () => {
      const { client, docs } = makeFakeFirestore();
      const tracker = PipelineRunTrackerLive(client);

      // Setup: run with 1 item, already chained once
      await Effect.runPromise(
        tracker.createPipelineRun({
          itemIds: ["video-1"],
          pipeline: "decision-trainer",
          runId: "run-abc",
        }),
      );
      // Complete pass-0 → creates pass-1
      await Effect.runPromise(
        tracker.completeUnitAndChain({
          childUnitId: "run-abc:pass-1:video-1",
          runId: "run-abc",
          unitId: "run-abc:pass-0:video-1",
        }),
      );
      // Complete pass-1 (final, no child)
      const result = await Effect.runPromise(
        tracker.completeUnitAndChain({
          childUnitId: null,
          runId: "run-abc",
          unitId: "run-abc:pass-1:video-1",
        }),
      );

      expect(result.isRunComplete).toBe(true);
      expect(result.hasFailures).toBe(false);

      // Run should be marked completed
      const runDoc = docs.get("ingest_runs/run-abc");
      expect(runDoc?.data.status).toBe("completed");
      expect(runDoc?.data.completedAt).toBeDefined();
    });

    it("is idempotent: no-op when unit already terminal", async () => {
      const { client } = makeFakeFirestore();
      const tracker = PipelineRunTrackerLive(client);

      await Effect.runPromise(
        tracker.createPipelineRun({
          itemIds: ["video-1"],
          pipeline: "decision-trainer",
          runId: "run-abc",
        }),
      );
      // Complete once
      await Effect.runPromise(
        tracker.completeUnitAndChain({
          childUnitId: null,
          runId: "run-abc",
          unitId: "run-abc:pass-0:video-1",
        }),
      );
      // Complete again — should not throw
      const result = await Effect.runPromise(
        tracker.completeUnitAndChain({
          childUnitId: null,
          runId: "run-abc",
          unitId: "run-abc:pass-0:video-1",
        }),
      );

      expect(result.isRunComplete).toBe(true);
    });
  });

  describe("failUnit", () => {
    it("marks unit failed, increments counters, reports hasFailures", async () => {
      const { client, docs } = makeFakeFirestore();
      const tracker = PipelineRunTrackerLive(client);

      await Effect.runPromise(
        tracker.createPipelineRun({
          itemIds: ["video-1"],
          pipeline: "decision-trainer",
          runId: "run-abc",
        }),
      );

      const result = await Effect.runPromise(
        tracker.failUnit({
          error: "LLM timeout",
          runId: "run-abc",
          unitId: "run-abc:pass-0:video-1",
        }),
      );

      const unit = docs.get("ingest_runs/run-abc/units/run-abc:pass-0:video-1");
      expect(unit?.data.status).toBe("failed");
      expect(unit?.data.error).toBe("LLM timeout");

      const runDoc = docs.get("ingest_runs/run-abc");
      expect(runDoc?.data.unitsTerminal).toBe(1);
      expect(runDoc?.data.unitsFailed).toBe(1);

      expect(result.hasFailures).toBe(true);
      expect(result.isRunComplete).toBe(true); // 1 terminal >= 1 created
      expect(runDoc?.data.status).toBe("completed_with_errors");
    });
  });

  describe("findOrphanedUnits", () => {
    it("returns pending units", async () => {
      const { client } = makeFakeFirestore();
      const tracker = PipelineRunTrackerLive(client);

      // Create run with 2 items, complete only 1
      await Effect.runPromise(
        tracker.createPipelineRun({
          itemIds: ["video-1", "video-2"],
          pipeline: "decision-trainer",
          runId: "run-abc",
        }),
      );
      await Effect.runPromise(
        tracker.completeUnitAndChain({
          childUnitId: null,
          runId: "run-abc",
          unitId: "run-abc:pass-0:video-1",
        }),
      );

      const orphans = await Effect.runPromise(
        tracker.findOrphanedUnits("run-abc"),
      );

      expect(orphans).toHaveLength(1);
      expect(orphans[0].itemId).toBe("video-2");
      expect(orphans[0].passIndex).toBe(0);
      expect(orphans[0].unitId).toBe("run-abc:pass-0:video-2");
    });
  });
});
