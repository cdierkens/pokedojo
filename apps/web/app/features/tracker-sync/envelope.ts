import type { DeckHint } from "@pokedojo/types";

import { DeckHintSchema } from "@pokedojo/types";
import { Data, Duration, Effect, Option, ParseResult, Schema } from "effect";

/** PTCGL Tracker log-sync envelope (contract v1) and the capped body reader. */

export const MAX_BODY_BYTES = 256 * 1024;
export const MAX_BODY_DRAIN_MS = 5_000;

export class EnvelopeError extends Data.TaggedError("EnvelopeError")<{
  readonly message: string;
  readonly reason: "empty-log" | "not-json" | "schema" | "unsupported-version";
}> {}

export class PayloadTooLargeError extends Data.TaggedError("PayloadTooLargeError")<{
  readonly limit: number;
}> {}

export const EnvelopeV1Schema = Schema.Struct({
  appVersion: Schema.String,
  deck: Schema.optional(Schema.Unknown),
  log: Schema.String,
  playerName: Schema.optional(Schema.String),
  savedAt: Schema.Date,
  schemaVersion: Schema.Literal(1),
});

export type EnvelopeV1 = Omit<Schema.Schema.Type<typeof EnvelopeV1Schema>, "deck"> & {
  readonly deckHint: DeckHint | null;
};

const decodeJson = Schema.decodeUnknown(Schema.parseJson());
const decodeV1 = Schema.decodeUnknown(EnvelopeV1Schema, { onExcessProperty: "ignore" });
const decodeHint = Schema.decodeUnknown(DeckHintSchema, { onExcessProperty: "ignore" });

const hintIssue = (error: ParseResult.ParseError): string => {
  const [issue] = ParseResult.ArrayFormatter.formatErrorSync(error);
  return issue === undefined
    ? "unknown issue"
    : `${issue.path.join(".") || "<root>"}: ${issue.message.slice(0, 200)}`;
};

/**
 * Decodes the optional deck payload as a hint. A malformed hint never rejects
 * the log: the raw battle log is authoritative and the player can assign a deck
 * without it.
 */
export const decodeDeckHint = (deck: unknown): Effect.Effect<DeckHint | null> =>
  deck === undefined || deck === null
    ? Effect.succeed(null)
    : decodeHint(deck).pipe(
        Effect.catchAll((error) =>
          Effect.as(Effect.logWarning(`tracker-sync: ignoring invalid deck hint (${hintIssue(error)})`), null),
        ),
      );

const hasForeignVersion = (value: unknown): boolean =>
  typeof value === "object" &&
  value !== null &&
  "schemaVersion" in value &&
  value.schemaVersion !== undefined &&
  value.schemaVersion !== 1;

export const decodeEnvelope = (text: string): Effect.Effect<EnvelopeV1, EnvelopeError> =>
  Effect.gen(function* () {
    const json = yield* decodeJson(text).pipe(
      Effect.mapError(() => new EnvelopeError({ message: "Body is not valid JSON", reason: "not-json" })),
    );
    if (hasForeignVersion(json)) {
      return yield* Effect.fail(new EnvelopeError({ message: "Only schemaVersion 1 is supported", reason: "unsupported-version" }));
    }
    const envelope = yield* decodeV1(json).pipe(
      Effect.mapError(
        (error) => new EnvelopeError({ message: ParseResult.TreeFormatter.formatErrorSync(error), reason: "schema" }),
      ),
    );
    if (envelope.log.trim() === "") {
      return yield* Effect.fail(new EnvelopeError({ message: "The log is empty", reason: "empty-log" }));
    }
    const { deck, ...base } = envelope;
    return { ...base, deckHint: yield* decodeDeckHint(deck) };
  });

const unreadable = () => new EnvelopeError({ message: "Request body could not be read", reason: "not-json" });

const drainChunks = (
  reader: ReadableStreamDefaultReader<Uint8Array>,
): Effect.Effect<void, EnvelopeError> =>
  Effect.tryPromise({ catch: unreadable, try: () => reader.read() }).pipe(
    Effect.flatMap((chunk) => (chunk.done ? Effect.void : drainChunks(reader))),
  );

const drainOrFail = (
  reader: ReadableStreamDefaultReader<Uint8Array>,
  limit: number,
  drainDeadlineMs: number,
): Effect.Effect<never, PayloadTooLargeError> =>
  Effect.gen(function* () {
    const result = yield* Effect.either(drainChunks(reader)).pipe(
      Effect.timeoutOption(Duration.millis(drainDeadlineMs)),
    );
    if (Option.isNone(result)) {
      yield* Effect.ignore(Effect.tryPromise({ catch: unreadable, try: () => reader.cancel() }));
      return yield* Effect.fail(new PayloadTooLargeError({ limit }));
    }
    yield* Effect.sync(() => {
      reader.releaseLock();
    });
    return yield* Effect.fail(new PayloadTooLargeError({ limit }));
  });

const drainBodyOrFail = (
  request: Pick<Request, "body">,
  limit: number,
  drainDeadlineMs: number,
): Effect.Effect<never, PayloadTooLargeError> =>
  request.body === null
    ? Effect.fail(new PayloadTooLargeError({ limit }))
    : drainOrFail(request.body.getReader(), limit, drainDeadlineMs);

const readChunks = (
  reader: ReadableStreamDefaultReader<Uint8Array>,
  limit: number,
  chunks: Uint8Array[],
  total: number,
  drainDeadlineMs: number,
): Effect.Effect<{ readonly chunks: readonly Uint8Array[]; readonly total: number }, EnvelopeError | PayloadTooLargeError> =>
  Effect.tryPromise({ catch: unreadable, try: () => reader.read() }).pipe(
    Effect.flatMap((chunk) => {
      if (chunk.done) return Effect.succeed({ chunks, total });
      const next = total + chunk.value.byteLength;
      if (next > limit) return drainOrFail(reader, limit, drainDeadlineMs);
      chunks.push(chunk.value);
      return readChunks(reader, limit, chunks, next, drainDeadlineMs);
    }),
  );

/** Reads the body as UTF-8, refusing anything over `limit` bytes by header or by stream. */
export const readCappedBody = (
  request: Pick<Request, "body" | "headers">,
  limit: number,
  drainDeadlineMs = MAX_BODY_DRAIN_MS,
): Effect.Effect<string, EnvelopeError | PayloadTooLargeError> =>
  Effect.gen(function* () {
    const declared = Number(request.headers.get("content-length") ?? "0");
    if (declared > limit) return yield* drainBodyOrFail(request, limit, drainDeadlineMs);
    if (request.body === null) return yield* Effect.fail(unreadable());
    const { chunks, total } = yield* readChunks(request.body.getReader(), limit, [], 0, drainDeadlineMs);
    const bytes = new Uint8Array(total);
    chunks.reduce((offset, chunk) => {
      bytes.set(chunk, offset);
      return offset + chunk.byteLength;
    }, 0);
    return new TextDecoder().decode(bytes);
  });
