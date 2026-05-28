import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";

import type { TransformerRun } from "../types.js";
import type { WatermarkFirestoreClient as WFCType } from "../watermark.js";

import { WatermarkFirestoreClient, WatermarkService, WatermarkServiceLive } from "../watermark.js";

// ---------------------------------------------------------------------------
// Mock Firestore
// ---------------------------------------------------------------------------

function makeMockFirestore(data: Record<string, Record<string, unknown>>): WFCType {
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- Minimal mock for unit tests
  const db = {
    collection: (name: string) => ({
      doc: (id: string) => ({
        get: async () => {
          const docData = data[`${name}/${id}`];
          return {
            data: () => docData ?? null,
            exists: !!docData,
          };
        },
        set: async (value: Record<string, unknown>) => {
          data[`${name}/${id}`] = value;
        },
      }),
    }),
  } as unknown as FirebaseFirestore.Firestore;
  return { db };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("WatermarkService", () => {
  it("returns null when no run exists", async () => {
    const store = makeMockFirestore({});
    const layer = WatermarkServiceLive.pipe(
      Layer.provide(Layer.succeed(WatermarkFirestoreClient, store)),
    );

    const result = await Effect.runPromise(
      WatermarkService.pipe(
        Effect.flatMap((svc) => svc.getLastRun("newsletter")),
        Effect.provide(layer),
      ),
    );

    expect(result).toBeNull();
  });

  it("saves and retrieves a run", async () => {
    const store = makeMockFirestore({});
    const layer = WatermarkServiceLive.pipe(
      Layer.provide(Layer.succeed(WatermarkFirestoreClient, store)),
    );

    const run: TransformerRun = {
      errors: [],
      itemsProcessed: 42,
      lastRunAt: "2026-05-28T10:00:00Z",
      lastWatermark: "2026-05-28T08:00:00Z",
      outputCount: 5,
      pipelineName: "newsletter",
      status: "completed",
    };

    await Effect.runPromise(
      WatermarkService.pipe(
        Effect.flatMap((svc) => svc.saveRun(run)),
        Effect.provide(layer),
      ),
    );

    const result = await Effect.runPromise(
      WatermarkService.pipe(
        Effect.flatMap((svc) => svc.getLastRun("newsletter")),
        Effect.provide(layer),
      ),
    );

    expect(result).toEqual(run);
  });

  it("overwrites previous run on save", async () => {
    const store = makeMockFirestore({});
    const layer = WatermarkServiceLive.pipe(
      Layer.provide(Layer.succeed(WatermarkFirestoreClient, store)),
    );

    const run1: TransformerRun = {
      errors: [],
      itemsProcessed: 10,
      lastRunAt: "2026-05-26T10:00:00Z",
      lastWatermark: "2026-05-26T08:00:00Z",
      outputCount: 2,
      pipelineName: "decision-trainer",
      status: "completed",
    };

    const run2: TransformerRun = {
      errors: ["pass failed"],
      itemsProcessed: 20,
      lastRunAt: "2026-05-27T10:00:00Z",
      lastWatermark: "2026-05-27T08:00:00Z",
      outputCount: 0,
      pipelineName: "decision-trainer",
      status: "failed",
    };

    await Effect.runPromise(
      WatermarkService.pipe(
        Effect.flatMap((svc) => Effect.all([svc.saveRun(run1), svc.saveRun(run2)], { concurrency: 1 })),
        Effect.provide(layer),
      ),
    );

    const result = await Effect.runPromise(
      WatermarkService.pipe(
        Effect.flatMap((svc) => svc.getLastRun("decision-trainer")),
        Effect.provide(layer),
      ),
    );

    expect(result?.status).toBe("failed");
    expect(result?.lastWatermark).toBe("2026-05-27T08:00:00Z");
  });
});
