# Transformer Watermark-On-Failure Fix — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stop `TransformerRunner` from advancing its watermark when a transform run fails, so failed batches are retried instead of silently skipped.

**Architecture:** `TransformerRunner.run` (monolithic `/transform/:pipeline` path) persists one `transformer_runs/{pipeline}` doc via `WatermarkService`. Step 5 currently writes `lastWatermark: newestIngested` unconditionally — even when `pipelineResult.status === "failed"`. The fix keeps the previous watermark on failure while still recording the failure (`status: "failed"` + `errors`) for observability.

**Tech Stack:** Effect 3.21.2 (`Effect.gen`, Layers), Vitest.

---

## Context

- The bug is at `apps/ingest/src/transform/transformer-runner.ts:171-179` (the `saveRun` call inside step 5).
- The previous watermark is available as `lastRun?.lastWatermark` (captured at line 101); it is `null` on the very first run.
- The distributed `pipeline/` path is unaffected — it uses `getLastCompletedRun`, which already skips failed runs.
- Existing test file: `apps/ingest/src/transform/__tests__/transformer-runner.test.ts` (has a `buildLayer(items, firestoreData)` helper that seeds a mock Firestore keyed as `"transformer_runs/{pipelineName}"`, and a `makePassThroughPipeline()` / failing-pipeline pattern).

---

## Task 1: Keep the previous watermark on failure (TDD)

**Files:**
- Modify: `apps/ingest/src/transform/transformer-runner.ts:164-180`
- Test: `apps/ingest/src/transform/__tests__/transformer-runner.test.ts`

- [ ] **Step 1: Write the failing test**

Append this test inside the existing `describe("TransformerRunner", ...)` block (after the existing `"handles pipeline failure gracefully"` test at the end of the file):

```ts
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
    // The key assertion: the watermark must NOT advance past the failed batch.
    expect(saved?.lastWatermark).toBe("2026-05-01T00:00:00Z");
    expect(saved?.errors).toContain("LLM timeout");
  });
```

- [ ] **Step 2: Run the test to verify it FAILS**

Run: `pnpm --filter @pokedojo/ingest test -- run src/transform/__tests__/transformer-runner.test.ts`
Expected: FAIL — `expected "2026-05-28T08:00:00Z" to be "2026-05-01T00:00:00Z"` (the current code writes `newestIngested`).

- [ ] **Step 3: Apply the fix**

In `apps/ingest/src/transform/transformer-runner.ts`, replace the step-5 block (lines 164-180):

```ts
          // 5. Update watermark (unless dry-run)
          if (!dryRun) {
            const failed = pipelineResult.status === "failed";
            const newestIngested = rawItems.reduce(
              (max, item) => (item.ingested_at > max ? item.ingested_at : max),
              rawItems[0].ingested_at,
            );

            yield* watermark.saveRun({
              errors: pipelineResult.passResults.flatMap((p) => [...p.errors]),
              itemsProcessed: rawItems.length,
              lastRunAt: new Date().toISOString(),
              // On failure, keep the previous watermark so the failed batch is
              // retried next run instead of being silently skipped.
              lastWatermark: failed ? (lastRun?.lastWatermark ?? "") : newestIngested,
              outputCount: pipelineResult.outputs.length,
              pipelineName: pipeline.name,
              status: failed ? "failed" : "completed",
            });
          }
```

- [ ] **Step 4: Run the test to verify it PASSES**

Run: `pnpm --filter @pokedojo/ingest test -- run src/transform/__tests__/transformer-runner.test.ts`
Expected: PASS — all tests in the file green (including the new one).

- [ ] **Step 5: Run lint + typecheck**

Run: `pnpm --filter @pokedojo/ingest lint && pnpm --filter @pokedojo/ingest typecheck`
Expected: both exit 0.

- [ ] **Step 6: Commit**

```bash
git add apps/ingest/src/transform/transformer-runner.ts apps/ingest/src/transform/__tests__/transformer-runner.test.ts
git commit -m "fix(ingest): keep transformer watermark on failed run"
```

---

## Self-Review

- **Spec coverage:** the issue's 5 acceptance criteria map to: keep-on-failure (Task 1 test), advance-on-success (existing `"updates watermark after successful run"` test still green), record failure (asserts `status === "failed"` + `errors`), dry-run no watermark (existing `"does not update watermark in dry-run mode"` test), unit test (Task 1).
- **Placeholders:** none.
- **Type consistency:** `lastRun?.lastWatermark` matches the `TransformerRun.lastWatermark` type already captured at line 101.
