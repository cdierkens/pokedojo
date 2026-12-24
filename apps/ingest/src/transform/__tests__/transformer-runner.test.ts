import { Effect, Layer, Schema } from "effect";
import { describe, expect, it } from "vitest";

import type { RawItemRow } from "../../bigquery/schema.js";
import type { GeminiServiceApi } from "../../summarize/gemini.js";
import type { Pipeline, PipelineSink } from "../types.js";
import type { WatermarkFirestoreClient as WFCType } from "../watermark.js";

import { geminiCacheStubs } from "../../test-helpers/gemini-stubs.js";
import { PassExecutionError } from "../errors.js";
import { DraftApprovalNotificationError } from "../newsletter/notify.js";
import {
  TransformerBQReader,
  TransformerLLM,
  TransformerRunner,
  TransformerRunnerLive,
} from "../transformer-runner.js";
import { WatermarkFirestoreClient, WatermarkServiceLive } from "../watermark.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeMockFirestore(data: Record<string, Record<string, unknown>> = {}): WFCType {
  // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- Minimal mock for unit tests
  const db = {
    collection: (name: string) => ({
      doc: (id: string) => ({
        get: async () => ({
          data: () => data[`${name}/${id}`] ?? null,
          exists: !!data[`${name}/${id}`],
        }),
        set: async (value: Record<string, unknown>) => {
          data[`${name}/${id}`] = value;
        },
      }),
    }),
  } as unknown as FirebaseFirestore.Firestore;
  return { db };
}

const mockItem: RawItemRow = {
  category: "strategy",
  content_hash: "abc123",
  content_type: "article",
  ingested_at: "2026-05-28T08:00:00Z",
  metadata: null,
  published_at: "2026-05-27T12:00:00Z",
  row_id: "row-1",
  run_id: "run-1",
  source: "pokebeach",
  source_item_id: "pb-article-1",
  tags: ["strategy"],
  title: "Top 10 Decks for Worlds 2026",
};

const noopLLM: GeminiServiceApi = {
  ...geminiCacheStubs,
  generateContent: () => Effect.succeed(""),
  generateJson: () => Effect.succeed("{}"),
};

function buildLayer(
  items: readonly RawItemRow[] = [mockItem],
  firestoreData: Record<string, Record<string, unknown>> = {},
) {
  const bqReader = Layer.succeed(TransformerBQReader, {
    queryForPipeline: () => Effect.succeed(items),
  });
  const llm = Layer.succeed(TransformerLLM, { service: noopLLM });
  const fsClient = Layer.succeed(WatermarkFirestoreClient, makeMockFirestore(firestoreData));
  const watermark = WatermarkServiceLive.pipe(Layer.provide(fsClient));

  return TransformerRunnerLive.pipe(
    Layer.provide(bqReader),
    Layer.provide(llm),
    Layer.provide(watermark),
  );
}

function makePassThroughPipeline(sink?: PipelineSink): Pipeline {
  return {
    description: "Test pipeline",
    inputQuery: (params) => ({
      contentType: "article",
      since: params.since,
    }),
    name: "test-pipeline",
    passes: [
      {
        execute: (input) => Effect.succeed(input.map((i) => {
          const row = i satisfies RawItemRow;
          return { processed: true, title: row.title };
        })),
        name: "pass-through",
        outputSchema: Schema.Unknown,
      },
    ],
    sink,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("TransformerRunner", () => {
  it("skips when no items returned from BQ", async () => {
    const layer = buildLayer([]);

    const result = await Effect.runPromise(
      TransformerRunner.pipe(
        Effect.flatMap((runner) => runner.run({
          pipeline: makePassThroughPipeline(),
        })),
        Effect.provide(layer),
      ),
    );

    expect(result.skipped).toBe(true);
    expect(result.itemsRead).toBe(0);
  });

  it("runs pipeline and returns outputs", async () => {
    const layer = buildLayer([mockItem]);

    const result = await Effect.runPromise(
      TransformerRunner.pipe(
        Effect.flatMap((runner) => runner.run({
          pipeline: makePassThroughPipeline(),
        })),
        Effect.provide(layer),
      ),
    );

    expect(result.skipped).toBe(false);
    expect(result.itemsRead).toBe(1);
    expect(result.pipelineResult.status).toBe("completed");
    expect(result.pipelineResult.outputs).toHaveLength(1);
  });

  it("calls sink.write when pipeline succeeds", async () => {
    let sinkCalled = false;
    let sinkOutputs: readonly unknown[] = [];

    const sink: PipelineSink = {
      write: (outputs) => {
        sinkCalled = true;
        sinkOutputs = outputs;
        return Effect.succeed({ collection: "test_collection", documentsWritten: outputs.length });
      },
    };

    const layer = buildLayer([mockItem]);

    await Effect.runPromise(
      TransformerRunner.pipe(
        Effect.flatMap((runner) => runner.run({
          pipeline: makePassThroughPipeline(sink),
        })),
        Effect.provide(layer),
      ),
    );

    expect(sinkCalled).toBe(true);
    expect(sinkOutputs).toHaveLength(1);
  });

  it("skips sink in dry-run mode", async () => {
    let sinkCalled = false;
    const sink: PipelineSink = {
      write: () => {
        sinkCalled = true;
        return Effect.succeed({ collection: "test", documentsWritten: 0 });
      },
    };

    const layer = buildLayer([mockItem]);

    const result = await Effect.runPromise(
      TransformerRunner.pipe(
        Effect.flatMap((runner) => runner.run({
          dryRun: true,
          pipeline: makePassThroughPipeline(sink),
        })),
        Effect.provide(layer),
      ),
    );

    expect(sinkCalled).toBe(false);
    expect(result.pipelineResult.status).toBe("completed");
  });

  it("propagates DraftApprovalNotificationError from the sink", async () => {
    const sinkError = new DraftApprovalNotificationError({
      editionId: "2026-05-28",
      kind: "provider",
      message: "provider down",
    });
    const sink: PipelineSink = {
      write: () => Effect.fail(sinkError),
    };
    const layer = buildLayer([mockItem]);

    const result = await Effect.runPromise(
      Effect.either(
        TransformerRunner.pipe(
          Effect.flatMap((runner) => runner.run({
            pipeline: makePassThroughPipeline(sink),
          })),
        ),
      ).pipe(Effect.provide(layer)),
    );

    expect(result._tag).toBe("Left");
    if (result._tag === "Left") {
      expect(result.left._tag).toBe("DraftApprovalNotificationError");
    }
  });

  it("updates watermark after successful run", async () => {
    const fsData: Record<string, Record<string, unknown>> = {};
    const layer = buildLayer([mockItem], fsData);

    await Effect.runPromise(
      TransformerRunner.pipe(
        Effect.flatMap((runner) => runner.run({
          pipeline: makePassThroughPipeline(),
        })),
        Effect.provide(layer),
      ),
    );

    const saved: Record<string, unknown> | undefined = fsData["transformer_runs/test-pipeline"];
    expect(saved).toBeDefined();
    expect(saved?.lastWatermark).toBe("2026-05-28T08:00:00Z");
    expect(saved?.status).toBe("completed");
    expect(saved?.itemsProcessed).toBe(1);
  });

  it("does not update watermark in dry-run mode", async () => {
    const fsData: Record<string, Record<string, unknown>> = {};
    const layer = buildLayer([mockItem], fsData);

    await Effect.runPromise(
      TransformerRunner.pipe(
        Effect.flatMap((runner) => runner.run({
          dryRun: true,
          pipeline: makePassThroughPipeline(),
        })),
        Effect.provide(layer),
      ),
    );

    expect(fsData["transformer_runs/test-pipeline"]).toBeUndefined();
  });

  it("handles pipeline failure gracefully", async () => {
    const failingPipeline: Pipeline = {
      description: "Failing test",
      inputQuery: () => ({ contentType: "article" }),
      name: "fail-pipeline",
      passes: [
        {
          execute: () => Effect.fail(new PassExecutionError({ message: "LLM timeout", pass: "fail-pass" })),
          name: "fail-pass",
          outputSchema: Schema.Unknown,
        },
      ],
    };

    const fsData: Record<string, Record<string, unknown>> = {};
    const layer = buildLayer([mockItem], fsData);

    const result = await Effect.runPromise(
      TransformerRunner.pipe(
        Effect.flatMap((runner) => runner.run({ pipeline: failingPipeline })),
        Effect.provide(layer),
      ),
    );

    expect(result.pipelineResult.status).toBe("failed");
    const saved: Record<string, unknown> | undefined = fsData["transformer_runs/fail-pipeline"];
    expect(saved?.status).toBe("failed");
    const errors = saved?.errors;
    expect(errors).toContain("LLM timeout");
  });

  it("keeps the previous watermark when the pipeline fails", async () => {
    const failingPipeline: Pipeline = {
      description: "Failing test",
      inputQuery: () => ({ contentType: "article" }),
      name: "fail-pipeline",
      passes: [
        {
          execute: () => Effect.fail(new PassExecutionError({ message: "LLM timeout", pass: "fail-pass" })),
          name: "fail-pass",
          outputSchema: Schema.Unknown,
        },
      ],
    };

    const fsData: Record<string, Record<string, unknown>> = {
      "transformer_runs/fail-pipeline": {
        lastWatermark: "2026-05-01T00:00:00Z",
        pipelineName: "fail-pipeline",
        status: "completed",
      },
    };
    const layer = buildLayer([mockItem], fsData);

    const result = await Effect.runPromise(
      TransformerRunner.pipe(
        Effect.flatMap((runner) => runner.run({ pipeline: failingPipeline })),
        Effect.provide(layer),
      ),
    );

    expect(result.pipelineResult.status).toBe("failed");
    const saved: Record<string, unknown> | undefined = fsData["transformer_runs/fail-pipeline"];
    expect(saved?.status).toBe("failed");
    expect(saved?.lastWatermark).toBe("2026-05-01T00:00:00Z");
    expect(saved?.errors).toContain("LLM timeout");
  });

  it("ignores the stored watermark when pipeline.useWatermark is false", async () => {
    let receivedSince: null | string | undefined;
    const bqReader = Layer.succeed(TransformerBQReader, {
      queryForPipeline: (_pipeline, _params, since) => {
        receivedSince = since;
        return Effect.succeed([mockItem]);
      },
    });
    const llm = Layer.succeed(TransformerLLM, { service: noopLLM });
    const fsClient = Layer.succeed(WatermarkFirestoreClient, makeMockFirestore({
      "transformer_runs/test-pipeline": {
        errors: [],
        itemsProcessed: 1,
        lastRunAt: "2026-05-27T00:00:00Z",
        lastWatermark: "2026-05-27T00:00:00Z",
        outputCount: 1,
        pipelineName: "test-pipeline",
        status: "completed",
      },
    }));
    const layer = TransformerRunnerLive.pipe(
      Layer.provide(bqReader),
      Layer.provide(llm),
      Layer.provide(WatermarkServiceLive.pipe(Layer.provide(fsClient))),
    );

    const result = await Effect.runPromise(
      TransformerRunner.pipe(
        Effect.flatMap((runner) => runner.run({
          pipeline: { ...makePassThroughPipeline(), useWatermark: false },
        })),
        Effect.provide(layer),
      ),
    );

    expect(result.skipped).toBe(false);
    expect(receivedSince).toBeNull();
  });
});
