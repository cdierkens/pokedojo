import { Data, Duration, Effect, Either, Option } from "effect";

/** Public form actions accept at most 256 KiB; workshop mutations may import backups up to 8 MiB. */
export const MAX_FORM_BODY_BYTES = 256 * 1024;
export const MAX_REQUEST_BODY_BYTES = 8 * 1024 * 1024;
export const MAX_SNAPSHOT_BYTES = 64 * 1024;
export const MAX_BODY_DRAIN_MS = 5_000;

export class RequestBodyError extends Data.TaggedError("RequestBodyError")<{
  readonly message: string;
  readonly reason: "too-large" | "unreadable";
}> {}

const unreadable = () => new RequestBodyError({ message: "Request body could not be read", reason: "unreadable" });
const tooLarge = () => new RequestBodyError({ message: "Request body is too large", reason: "too-large" });

const drainChunks = (
  reader: ReadableStreamDefaultReader<Uint8Array>,
): Effect.Effect<void, RequestBodyError> =>
  Effect.tryPromise({ catch: unreadable, try: () => reader.read() }).pipe(
    Effect.flatMap((chunk) => (chunk.done ? Effect.void : drainChunks(reader))),
  );

const drainOrFail = (
  reader: ReadableStreamDefaultReader<Uint8Array>,
  drainDeadlineMs: number,
): Effect.Effect<never, RequestBodyError> =>
  Effect.gen(function* () {
    const result = yield* Effect.either(drainChunks(reader)).pipe(
      Effect.timeoutOption(Duration.millis(drainDeadlineMs)),
    );
    if (Option.isNone(result)) {
      yield* Effect.ignore(Effect.tryPromise({ catch: unreadable, try: () => reader.cancel() }));
      return yield* Effect.fail(tooLarge());
    }
    yield* Effect.sync(() => {
      reader.releaseLock();
    });
    return yield* Effect.fail(tooLarge());
  });

const drainBodyOrFail = (
  request: Pick<Request, "body">,
  drainDeadlineMs: number,
): Effect.Effect<never, RequestBodyError> =>
  request.body === null ? Effect.fail(tooLarge()) : drainOrFail(request.body.getReader(), drainDeadlineMs);

const readChunks = (
  reader: ReadableStreamDefaultReader<Uint8Array>,
  limit: number,
  chunks: Uint8Array[],
  total: number,
  drainDeadlineMs: number,
): Effect.Effect<{ readonly chunks: readonly Uint8Array[]; readonly total: number }, RequestBodyError> =>
  Effect.tryPromise({ catch: unreadable, try: () => reader.read() }).pipe(
    Effect.flatMap((chunk) => {
      if (chunk.done) return Effect.succeed({ chunks, total });
      const next = total + chunk.value.byteLength;
      if (next > limit) return drainOrFail(reader, drainDeadlineMs);
      chunks.push(chunk.value);
      return readChunks(reader, limit, chunks, next, drainDeadlineMs);
    }),
  );

export const readCappedBytes = (
  request: Pick<Request, "body" | "headers">,
  limit: number,
  drainDeadlineMs = MAX_BODY_DRAIN_MS,
): Effect.Effect<Uint8Array<ArrayBuffer>, RequestBodyError> =>
  Effect.gen(function* () {
    const declared = Number(request.headers.get("content-length") ?? "0");
    if (Number.isFinite(declared) && declared > limit) {
      return yield* drainBodyOrFail(request, drainDeadlineMs);
    }
    if (request.body === null) return yield* Effect.fail(unreadable());
    const { chunks, total } = yield* readChunks(request.body.getReader(), limit, [], 0, drainDeadlineMs);
    const bytes = new Uint8Array(total);
    chunks.reduce((offset, chunk) => {
      bytes.set(chunk, offset);
      return offset + chunk.byteLength;
    }, 0);
    return bytes;
  });

export const readCappedFormData = (
  request: Pick<Request, "body" | "headers">,
  limit = MAX_FORM_BODY_BYTES,
): Effect.Effect<FormData, RequestBodyError> =>
  Effect.gen(function* () {
    const bytes = yield* readCappedBytes(request, limit);
    const contentType = request.headers.get("content-type") ?? "";
    const body = new Uint8Array(bytes);
    return yield* Effect.tryPromise({
      catch: () => new RequestBodyError({ message: "Malformed form body", reason: "unreadable" }),
      try: () => new Response(body, { headers: { "content-type": contentType } }).formData(),
    });
  });

/** Route-handler bridge: throws a 413/400 Response so React Router stops before any write. */
export const requireFormData = async (
  request: Pick<Request, "body" | "headers">,
  limit = MAX_FORM_BODY_BYTES,
): Promise<FormData> => {
  const result = await Effect.runPromise(Effect.either(readCappedFormData(request, limit)));
  if (Either.isRight(result)) return result.right;
  if (result.left.reason === "too-large") {
    // eslint-disable-next-line no-restricted-syntax -- React Router route handlers signal 4xx by throwing a Response
    throw new Response("Payload Too Large", { status: 413 });
  }
  // eslint-disable-next-line no-restricted-syntax -- React Router route handlers signal 4xx by throwing a Response
  throw new Response("Malformed request body", { status: 400 });
};
