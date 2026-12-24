import { HttpServerRequest, HttpServerResponse } from "@effect/platform";
import { HttpRouter } from "@effect/platform";
import { MailerSendClientLive, MailerSendConfig } from "@pokedojo/email";
import { Effect, Layer, Schema } from "effect";
import { randomUUID } from "node:crypto";

import type { PassContext, Pipeline } from "../transform/types.js";

import { BigQueryClientLive } from "../bigquery/client.js";
import { FirestoreClient, FirestoreClientLive } from "../firestore-client.js";
import { GeminiService, GeminiServiceLive } from "../summarize/gemini.js";
import { createArchetypeProfilerPipelineWithSink } from "../transform/archetype-profiler/pipeline.js";
import { TransformerBQReaderLive } from "../transform/bq-reader-live.js";
import { makeCardNormalizerPipeline } from "../transform/card-normalizer/pipeline.js";
import { createCardNormalizerSink } from "../transform/card-normalizer/sink.js";
import { makeDecisionTrainerPipeline } from "../transform/decision-trainer/pipeline.js";
import { createDecisionTrainerSink } from "../transform/decision-trainer/sink.js";
import { createFormatWindowPipelineWithSink } from "../transform/format-window/pipeline.js";
import { createMatchupBaselinePipelineWithSink } from "../transform/matchup-baseline/pipeline.js";
import {
  DraftApprovalNotifier,
  DraftApprovalNotifierLive,
  DraftApprovalRecipientConfig,
} from "../transform/newsletter/notify.js";
import { createNewsletterPipeline } from "../transform/newsletter/pipeline.js";
import { runPipeline } from "../transform/runner.js";
import { TransformerLLM, TransformerRunner, TransformerRunnerLive } from "../transform/transformer-runner.js";
import { WatermarkFirestoreClient, WatermarkServiceLive } from "../transform/watermark.js";

/** Bridge: provide WatermarkFirestoreClient from FirestoreClient */
const WatermarkFirestoreClientLive = Layer.effect(
  WatermarkFirestoreClient,
  Effect.map(FirestoreClient, ({ db }) => ({ db })),
);

/** TransformerLLM layer — wraps GeminiService for the TransformerRunner */
const TransformerLLMLive = Layer.effect(
  TransformerLLM,
  Effect.map(GeminiService, (service) => ({ service })),
);

export function createApprovalRecipientLayer(env: Readonly<Record<string, string | undefined>>) {
  return Layer.sync(DraftApprovalRecipientConfig, () => ({
    recipientEmail: env.NEWSLETTER_APPROVAL_EMAIL ?? "",
  }));
}

export function createMailerSendConfigLayer(env: Readonly<Record<string, string | undefined>>) {
  return Layer.sync(MailerSendConfig, () => ({
    apiKey: env.MAILERSEND_API_KEY ?? "",
    fromEmail: env.MAILERSEND_FROM_EMAIL ?? "",
    fromName: "PokeDojo",
  }));
}

const MailerSendConfigFromEnv = createMailerSendConfigLayer(process.env);
const ApprovalRecipientFromEnv = createApprovalRecipientLayer(process.env);

const TransformBody = Schema.Struct({
  input: Schema.optional(Schema.Array(Schema.Unknown)),
  params: Schema.optional(Schema.Record({ key: Schema.String, value: Schema.Unknown })),
  startFromPass: Schema.optional(Schema.Number),
});

// --- Handler ---

export function handleTransformError(error: unknown) {
  return Effect.gen(function* () {
    const tag =
      error && typeof error === "object" && "_tag" in error
        ? String(error._tag)
        : "UnknownError";

    if (tag === "ParseError" || tag === "RequestError") {
      return yield* HttpServerResponse.json(
        { error: "Invalid request body" },
        { status: 400 },
      );
    }

    const message =
      error && typeof error === "object" && "message" in error
        ? String(error.message)
        : "Unknown error";
    const kind =
      error && typeof error === "object" && "kind" in error
        ? String(error.kind)
        : undefined;
    const editionId =
      error && typeof error === "object" && "editionId" in error
        ? String(error.editionId)
        : undefined;
    const cause =
      error && typeof error === "object" && "cause" in error ? error.cause : undefined;
    const causeTag =
      cause && typeof cause === "object" && "_tag" in cause
        ? String(cause._tag)
        : undefined;
    const causeMessage =
      cause && typeof cause === "object" && "message" in cause
        ? String(cause.message)
        : undefined;
    const causeStatusCode =
      cause && typeof cause === "object" && "statusCode" in cause
        ? String(cause.statusCode)
        : undefined;
    const causeRetryAfter =
      cause && typeof cause === "object" && "retryAfter" in cause
        ? String(cause.retryAfter)
        : undefined;

    const causeSummaryParts: string[] = [];
    if (causeTag !== undefined) causeSummaryParts.push(`cause=${causeTag}`);
    if (causeStatusCode !== undefined) causeSummaryParts.push(`statusCode=${causeStatusCode}`);
    if (causeMessage !== undefined) causeSummaryParts.push(`causeMessage=${causeMessage}`);
    if (causeRetryAfter !== undefined) causeSummaryParts.push(`retryAfter=${causeRetryAfter}`);
    const causeSummary = causeSummaryParts.length > 0
      ? ` (${causeSummaryParts.join(" ")})`
      : "";

    yield* Effect.logError(`Transform handler failed: ${message}${causeSummary}`).pipe(
      Effect.annotateLogs({
        ...(causeMessage === undefined ? {} : { causeMessage }),
        ...(causeRetryAfter === undefined ? {} : { causeRetryAfter }),
        ...(causeStatusCode === undefined ? {} : { causeStatusCode }),
        ...(causeTag === undefined ? {} : { causeTag }),
        ...(editionId === undefined ? {} : { editionId }),
        ...(kind === undefined ? {} : { kind }),
        tag,
      }),
    );

    return yield* HttpServerResponse.json(
      {
        ...(editionId === undefined ? {} : { editionId }),
        error: message,
        ...(kind === undefined ? {} : { kind }),
        tag,
      },
      { status: 500 },
    );
  });
}

export const transformHandler = Effect.gen(function* () {
  const routeParams = yield* HttpRouter.params;
  const pipelineName = routeParams.pipeline ?? "";

  // Build pipeline with sink when available
  const firestoreClient = yield* FirestoreClient;
  const notifier = yield* DraftApprovalNotifier;
  const pipelines: Record<string, Pipeline> = {
    "archetype-profiler": createArchetypeProfilerPipelineWithSink(firestoreClient.db),
    "card-normalizer": makeCardNormalizerPipeline(createCardNormalizerSink(firestoreClient.db)),
    "decision-trainer": makeDecisionTrainerPipeline(createDecisionTrainerSink(firestoreClient.db)),
    "format-window": createFormatWindowPipelineWithSink(firestoreClient.db),
    "matchup-baseline": createMatchupBaselinePipelineWithSink(firestoreClient.db),
    "newsletter": createNewsletterPipeline(firestoreClient.db, notifier),
  };

  const pipeline = pipelines[pipelineName];
  if (!pipeline) {
    return yield* HttpServerResponse.json(
      { error: `Pipeline not found: ${pipelineName}` },
      { status: 404 },
    );
  }

  const body = yield* HttpServerRequest.schemaBodyJson(TransformBody);
  const params = body.params ?? {};

  // Scheduled invocations pass no input — use TransformerRunner for full BQ→sink flow
  if (!body.input || body.input.length === 0) {
    const runner = yield* TransformerRunner;
    const result = yield* runner.run({ params, pipeline });

    return yield* HttpServerResponse.json(
      {
        itemsRead: result.itemsRead,
        outputs: result.pipelineResult.outputs.length,
        passResults: result.pipelineResult.passResults.map((r) => ({
          errors: r.errors,
          inputCount: r.inputCount,
          outputCount: r.outputCount,
          passName: r.passName,
        })),
        runId: result.runId,
        skipped: result.skipped,
        status: result.pipelineResult.status,
      },
      { status: result.pipelineResult.status === "failed" ? 500 : 200 },
    );
  }

  // Manual invocation with explicit input (testing/development)
  const runId = `${pipeline.name}-${randomUUID().slice(0, 8)}`;
  const llm = yield* GeminiService;
  const ctx: PassContext = { llm, params, passOutputs: {}, runId };

  const writeToBQ = (_table: string, _rows: readonly unknown[]) =>
    Effect.succeed(undefined);

  const result = yield* runPipeline({
    ctx,
    input: body.input,
    passes: pipeline.passes,
    startFromPass: body.startFromPass,
    writeToBQ,
  });

  return yield* HttpServerResponse.json(
    {
      outputs: result.outputs,
      passResults: result.passResults.map((r) => ({
        errors: r.errors,
        inputCount: r.inputCount,
        outputCount: r.outputCount,
        passName: r.passName,
      })),
      runId: result.runId,
      status: result.status,
    },
    { status: result.status === "failed" ? 500 : 200 },
  );
}).pipe(
  Effect.provide(TransformerRunnerLive),
  Effect.provide(DraftApprovalNotifierLive),
  Effect.provide(MailerSendClientLive),
  Effect.provide(MailerSendConfigFromEnv),
  Effect.provide(ApprovalRecipientFromEnv),
  Effect.provide(TransformerLLMLive),
  Effect.provide(TransformerBQReaderLive),
  Effect.provide(BigQueryClientLive),
  Effect.provide(WatermarkServiceLive),
  Effect.provide(WatermarkFirestoreClientLive),
  Effect.provide(FirestoreClientLive),
  Effect.provide(GeminiServiceLive),
  Effect.catchAll(handleTransformError),
);
