import {
  makePipelineUnitId,
  PipelineChainError,
  PipelinePassError,
  PipelineRunTracker,
  type PipelineTaskPayload,
  PipelineUnitAlreadyProcessedError,
  type PipelineWorkResult,
  RunCompletion,
  UnitTracker,
} from "@pokedojo/ingest-framework";
/**
 * PipelineWorker — processes a single pipeline work unit (one item × one pass):
 *
 * 1. Claim unit (idempotent gate)
 * 2. Load input (BQ for pass-0, intermediates for pass-N)
 * 3. Execute pass
 * 4. Atomic chain: write output + mark done + create child unit
 * 5. Enqueue next pass (or write to sink if final)
 */
import { Effect, Option } from "effect";

import type { RawItemRow } from "../bigquery/schema.js";
import type { PassContext } from "../transform/types.js";

import { makeContextGroundingHookFrom } from "../context/context-grounding-hook.js";
import { ContextResolver } from "../context/context-resolver.js";
import { DecklistFirestoreClient } from "../context/decklist-source-firestore.js";
import { TransformerBQReader } from "../transform/transformer-runner.js";
import { TransformerLLM } from "../transform/transformer-runner.js";
import { PipelineIntermediates } from "./intermediates.js";
import { PipelineTaskDispatcher } from "./pipeline-dispatcher.js";
import { PipelineRegistry } from "./registry.js";

// ---------------------------------------------------------------------------
// Work Logic
// ---------------------------------------------------------------------------

export const workPipelineUnit = (payload: PipelineTaskPayload) =>
  Effect.gen(function* () {
    const { itemId, passIndex, pipeline, runId } = payload;
    const unitId = makePipelineUnitId(runId, passIndex, itemId);

    const unitTracker = yield* UnitTracker;
    const pipelineTracker = yield* PipelineRunTracker;
    const registry = yield* PipelineRegistry;
    const intermediates = yield* PipelineIntermediates;
    const taskDispatcher = yield* PipelineTaskDispatcher;
    const llm = yield* TransformerLLM;
    const runCompletion = yield* RunCompletion;

    // 1. Resolve pipeline + pass
    let resolved = yield* registry.resolve(pipeline);

    // Construct context grounding hook from Effect context if flagged and not already set
    if (resolved.needsContextGrounding && !resolved.contextGrounding) {
      const maybeResolver = yield* Effect.serviceOption(ContextResolver);
      if (Option.isSome(maybeResolver)) {
        const maybeFirestore = yield* Effect.serviceOption(DecklistFirestoreClient);
        const firestoreClient = Option.isSome(maybeFirestore) ? maybeFirestore.value : undefined;
        resolved = { ...resolved, contextGrounding: makeContextGroundingHookFrom(maybeResolver.value, firestoreClient) };
      }
    }

    const passConfig = resolved.config.passes[passIndex];
    const pass = resolved.passes[passIndex];

    if (!passConfig || !pass) {
      return yield* Effect.fail(
        new PipelinePassError({
          itemId,
          message: `Pass index ${passIndex} out of range for pipeline ${pipeline}`,
          passIndex,
          passName: `pass-${passIndex}`,
        }),
      );
    }

    // 2. Claim unit (idempotent gate)
    const claim = yield* unitTracker.claimUnit(runId, unitId);
    if (claim.outcome === "already_terminal" || claim.outcome === "run_terminal") {
      return {
        childUnitId: null,
        isRunComplete: false,
        itemId,
        passIndex,
        passName: passConfig.name,
        runId,
        status: "already_processed" as const,
      } satisfies PipelineWorkResult;
    }
    if (claim.outcome === "already_claimed") {
      // Unit is being actively processed by another worker (within lease TTL)
      return yield* Effect.fail(
        new PipelineUnitAlreadyProcessedError({ runId, unitId }),
      );
    }

    yield* Effect.logInfo(
      `[pipeline:${pipeline}] Working ${passConfig.name} for item ${itemId} (unit: ${unitId})`,
    );

    // 3. Load input
    let input: readonly unknown[];
    if (passIndex === 0) {
      // Pass-0 reads from BQ
      const bqReader = yield* TransformerBQReader;
      const rawItems: readonly RawItemRow[] = yield* Effect.mapError(
        bqReader.queryForPipeline(
          {
            description: resolved.config.description,
            inputQuery: () => resolved.config.inputQuery({}),
            name: resolved.config.name,
            passes: resolved.passes,
          },
          {},
          null,
        ),
        (cause) =>
          new PipelinePassError({
            cause,
            itemId,
            message: `Failed to load BQ input: ${cause.message}`,
            passIndex,
            passName: passConfig.name,
          }),
      );
      // Filter to just this item
      const thisItem = rawItems.find((r) => r.source_item_id === itemId);
      input = thisItem ? [thisItem] : [];
    } else {
      // Pass-N reads intermediate from previous pass
      const prevPassName = resolved.config.passes[passIndex - 1]?.name;
      if (!prevPassName) {
        return yield* Effect.fail(
          new PipelinePassError({
            itemId,
            message: `Cannot find previous pass for index ${passIndex}`,
            passIndex,
            passName: passConfig.name,
          }),
        );
      }
      const prevOutput = yield* Effect.mapError(
        intermediates.read({ itemId, passName: prevPassName, runId }),
        (cause) =>
          new PipelinePassError({
            cause,
            itemId,
            message: `Failed to read intermediate: ${cause.message}`,
            passIndex,
            passName: passConfig.name,
          }),
      );
      // Previous pass output may be an array or single item
      input = Array.isArray(prevOutput) ? prevOutput : [prevOutput];
    }

    if (input.length === 0) {
      // No input → fail the unit
      yield* pipelineTracker.failUnit({
        error: `No input available for ${passConfig.name}/${itemId}`,
        runId,
        unitId,
      });
      return {
        childUnitId: null,
        isRunComplete: false,
        itemId,
        passIndex,
        passName: passConfig.name,
        runId,
        status: "failed" as const,
      } satisfies PipelineWorkResult;
    }

    // 4. Build passOutputs from all prior passes (pass-0 through pass-(N-2))
    //    The immediate predecessor (pass-(N-1)) provides the `input` array.
    //    All earlier passes go into passOutputs for context.
    const passOutputs: Record<string, readonly unknown[]> = {};
    if (passIndex >= 2) {
      // Load intermediates from all passes before the immediate predecessor
      for (let i = 0; i < passIndex - 1; i++) {
        const priorPassName = resolved.config.passes[i]?.name;
        if (!priorPassName) continue;
        const priorOutput = yield* Effect.catchAll(
          intermediates.read({ itemId, passName: priorPassName, runId }),
          () => Effect.succeed(null),
        );
        if (priorOutput !== null) {
          passOutputs[priorPassName] = Array.isArray(priorOutput) ? priorOutput : [priorOutput];
        }
      }
    }

    // 5. Resolve shared context (runs once per run, cached via intermediates)
    //    If contextGrounding is configured, it's a hard gate — no context = no pipeline.
    let cacheName: string | undefined;
    if (resolved.contextGrounding) {
      // Check if context was already resolved for this run
      const cachedContext = yield* Effect.catchAll(
        intermediates.read({ itemId, passName: "_context", runId }),
        () => Effect.succeed(null),
      );
      // Intermediates write stores as array — extract cacheName from first element
      cacheName = extractCacheName(cachedContext);
      if (!cacheName) {
        // First unit in this run — resolve context from raw item title
        const firstInput = input[0];
        const title = extractTitle(firstInput);
        if (!title) {
          return yield* Effect.fail(
            new PipelinePassError({
              itemId,
              message: "Context grounding required but raw item has no title to parse players from",
              passIndex,
              passName: passConfig.name,
            }),
          );
        }
        cacheName = yield* Effect.mapError(
          resolved.contextGrounding.resolve({
            displayName: `${pipeline}/${runId}/${itemId}`,
            itemId,
            llm: llm.service,
            title,
          }),
          (err) =>
            new PipelinePassError({
              cause: err,
              itemId,
              message: `Context grounding failed: ${err.message}`,
              passIndex,
              passName: passConfig.name,
            }),
        );
        // Persist for subsequent passes
        yield* Effect.catchAll(
          intermediates.write({ itemId, output: [{ cacheName }], passName: "_context", runId }),
          (err) =>
            Effect.logWarning(
              `[pipeline:${pipeline}] Failed to persist context cache name: ${err.message}`,
            ),
        );
      }
    }

    // 6. Execute pass
    const ctx: PassContext = {
      cacheName,
      llm: llm.service,
      params: {},
      passOutputs,
      runId,
    };

    const outputs = yield* Effect.mapError(
      pass.execute(input, ctx),
      (cause) =>
        new PipelinePassError({
          cause,
          itemId,
          message: `Pass execution failed: ${cause.message}`,
          passIndex,
          passName: passConfig.name,
        }),
    );

    yield* Effect.logInfo(
      `[pipeline:${pipeline}] ${passConfig.name} produced ${outputs.length} outputs for item ${itemId}`,
    );

    // 5. Write intermediate output
    yield* intermediates.write({
      itemId,
      output: outputs,
      passName: passConfig.name,
      runId,
    });

    // 5b. Publish final outputs (e.g. write to scenarios collection)
    const isLastPass = passConfig.isFinal;
    if (isLastPass && outputs.length > 0 && resolved.publish) {
      yield* Effect.mapError(resolved.publish(outputs), (cause) =>
        new PipelinePassError({
          cause,
          itemId,
          message: `Publish failed: ${cause.message}`,
          passIndex,
          passName: passConfig.name,
        }),
      );
    }

    // 6. Determine child unit (next pass)
    const childUnitId = isLastPass
      ? null
      : makePipelineUnitId(runId, passIndex + 1, itemId);

    // 7. Atomic chain: mark done + create child + update counters
    const chainResult = yield* Effect.mapError(
      pipelineTracker.completeUnitAndChain({
        childUnitId,
        runId,
        unitId,
      }),
      (cause) =>
        new PipelineChainError({
          cause,
          message: `Chain transaction failed: ${cause.message}`,
          parentUnitId: unitId,
          runId,
        }),
    );

    // 8. Enqueue next task (after transaction succeeds)
    if (childUnitId) {
      const nextPayload: PipelineTaskPayload = {
        itemId,
        passIndex: passIndex + 1,
        pipeline,
        runId,
        type: "pipeline",
      };
      // Best-effort enqueue — reconciliation sweep handles failures
      yield* Effect.catchAll(
        taskDispatcher.enqueue(nextPayload),
        (err) =>
          Effect.logWarning(
            `[pipeline:${pipeline}] Failed to enqueue next pass: ${err.message} — reconciliation will retry`,
          ),
      );
    }

    // 9. If final pass completed and run is done → handle watermark + cleanup
    if (chainResult.isRunComplete) {
      yield* Effect.logInfo(
        `[pipeline:${pipeline}] Run ${runId} complete` +
        (chainResult.hasFailures ? " (with failures)" : ""),
      );
      // Clean up context cache if one was created
      if (cacheName && resolved.contextGrounding) {
        yield* Effect.catchAll(
          resolved.contextGrounding.cleanup(cacheName),
          (err) =>
            Effect.logWarning(
              `[pipeline:${pipeline}] Context cache cleanup failed: ${err.message}`,
            ),
        );
      }
      if (!chainResult.hasFailures) {
        yield* runCompletion.markRunComplete(runId);
      } else {
        yield* runCompletion.markRunComplete(runId);
      }
    }

    return {
      childUnitId,
      isRunComplete: chainResult.isRunComplete,
      itemId,
      passIndex,
      passName: passConfig.name,
      runId,
      status: "succeeded" as const,
    } satisfies PipelineWorkResult;
  });

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Extract cacheName from intermediates read result (stored as [{cacheName}]) */
function extractCacheName(data: unknown): string | undefined {
  if (!Array.isArray(data) || data.length === 0) return undefined;
  const first: unknown = data[0];
  if (typeof first !== "object" || first === null) return undefined;
  if (!("cacheName" in first)) return undefined;
  // 'in' narrows to object with key, safe to access
  const val = first.cacheName;
  return typeof val === "string" ? val : undefined;
}

/** Extract title string from a raw input item */
function extractTitle(item: unknown): string | undefined {
  if (typeof item !== "object" || item === null) return undefined;
  if (!("title" in item)) return undefined;
  const val = item.title;
  return typeof val === "string" && val.length > 0 ? val : undefined;
}
