import { Duration, Effect, Option } from "effect";

export interface CappedStreamErrors<E> {
  readonly tooLarge: () => E;
  readonly unreadable: () => E;
}

const drainChunks = <E>(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  errors: CappedStreamErrors<E>,
): Effect.Effect<void, E> =>
  Effect.tryPromise({ catch: errors.unreadable, try: () => reader.read() }).pipe(
    Effect.flatMap((chunk) => (chunk.done ? Effect.void : drainChunks(reader, errors))),
  );

const drainOrFail = <E>(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  drainDeadlineMs: number,
  errors: CappedStreamErrors<E>,
): Effect.Effect<never, E> =>
  Effect.gen(function* () {
    const result = yield* Effect.either(drainChunks(reader, errors)).pipe(
      Effect.timeoutOption(Duration.millis(drainDeadlineMs)),
    );
    if (Option.isNone(result)) {
      yield* Effect.ignore(Effect.tryPromise({ catch: errors.unreadable, try: () => reader.cancel() }));
      return yield* Effect.fail(errors.tooLarge());
    }
    yield* Effect.sync(() => {
      reader.releaseLock();
    });
    return yield* Effect.fail(errors.tooLarge());
  });

const drainBodyOrFail = <E>(
  request: Pick<Request, "body">,
  drainDeadlineMs: number,
  errors: CappedStreamErrors<E>,
): Effect.Effect<never, E> =>
  request.body === null
    ? Effect.fail(errors.tooLarge())
    : drainOrFail(request.body.getReader(), drainDeadlineMs, errors);

const readChunks = <E>(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  limit: number,
  chunks: Uint8Array[],
  total: number,
  drainDeadlineMs: number,
  errors: CappedStreamErrors<E>,
): Effect.Effect<{ readonly chunks: readonly Uint8Array[]; readonly total: number }, E> =>
  Effect.tryPromise({ catch: errors.unreadable, try: () => reader.read() }).pipe(
    Effect.flatMap((chunk) => {
      if (chunk.done) return Effect.succeed({ chunks, total });
      const next = total + chunk.value.byteLength;
      if (next > limit) return drainOrFail(reader, drainDeadlineMs, errors);
      chunks.push(chunk.value);
      return readChunks(reader, limit, chunks, next, drainDeadlineMs, errors);
    }),
  );

export const readCappedRequestBody = <E>(
  request: Pick<Request, "body" | "headers">,
  limit: number,
  drainDeadlineMs: number,
  errors: CappedStreamErrors<E>,
): Effect.Effect<Uint8Array<ArrayBuffer>, E> =>
  Effect.gen(function* () {
    const declared = Number(request.headers.get("content-length") ?? "0");
    if (declared > limit) return yield* drainBodyOrFail(request, drainDeadlineMs, errors);
    if (request.body === null) return yield* Effect.fail(errors.unreadable());
    const { chunks, total } = yield* readChunks(
      request.body.getReader(),
      limit,
      [],
      0,
      drainDeadlineMs,
      errors,
    );
    const bytes = new Uint8Array(total);
    chunks.reduce((offset, chunk) => {
      bytes.set(chunk, offset);
      return offset + chunk.byteLength;
    }, 0);
    return bytes;
  });
