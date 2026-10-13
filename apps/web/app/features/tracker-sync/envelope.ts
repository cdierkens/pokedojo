import { Data, Effect, ParseResult, Schema } from "effect";

/** PTCGL Tracker log-sync envelope (contract v1) and the capped body reader. */

export const MAX_BODY_BYTES = 256 * 1024;

export class EnvelopeError extends Data.TaggedError("EnvelopeError")<{
  readonly message: string;
  readonly reason: "empty-log" | "not-json" | "schema" | "unsupported-version";
}> {}

export class PayloadTooLargeError extends Data.TaggedError("PayloadTooLargeError")<{
  readonly limit: number;
}> {}

export const EnvelopeV1Schema = Schema.Struct({
  appVersion: Schema.String,
  log: Schema.String,
  playerName: Schema.optional(Schema.String),
  savedAt: Schema.Date,
  schemaVersion: Schema.Literal(1),
});

export type EnvelopeV1 = Schema.Schema.Type<typeof EnvelopeV1Schema>;

const decodeJson = Schema.decodeUnknown(Schema.parseJson());
const decodeV1 = Schema.decodeUnknown(EnvelopeV1Schema, { onExcessProperty: "ignore" });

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
    return envelope;
  });

const unreadable = () => new EnvelopeError({ message: "Request body could not be read", reason: "not-json" });

const readChunks = (
  reader: ReadableStreamDefaultReader<Uint8Array>,
  limit: number,
  chunks: Uint8Array[],
  total: number,
): Effect.Effect<{ readonly chunks: readonly Uint8Array[]; readonly total: number }, EnvelopeError | PayloadTooLargeError> =>
  Effect.tryPromise({ catch: unreadable, try: () => reader.read() }).pipe(
    Effect.flatMap((chunk) => {
      if (chunk.done) return Effect.succeed({ chunks, total });
      const next = total + chunk.value.byteLength;
      if (next > limit) {
        return Effect.ignore(Effect.tryPromise({ catch: unreadable, try: () => reader.cancel() })).pipe(
          Effect.zipRight(Effect.fail(new PayloadTooLargeError({ limit }))),
        );
      }
      chunks.push(chunk.value);
      return readChunks(reader, limit, chunks, next);
    }),
  );

/** Reads the body as UTF-8, refusing anything over `limit` bytes by header or by stream. */
export const readCappedBody = (
  request: Pick<Request, "body" | "headers">,
  limit: number,
): Effect.Effect<string, EnvelopeError | PayloadTooLargeError> =>
  Effect.gen(function* () {
    const declared = Number(request.headers.get("content-length") ?? "0");
    if (declared > limit) return yield* Effect.fail(new PayloadTooLargeError({ limit }));
    if (request.body === null) return yield* Effect.fail(unreadable());
    const { chunks, total } = yield* readChunks(request.body.getReader(), limit, [], 0);
    const bytes = new Uint8Array(total);
    chunks.reduce((offset, chunk) => {
      bytes.set(chunk, offset);
      return offset + chunk.byteLength;
    }, 0);
    return new TextDecoder().decode(bytes);
  });
