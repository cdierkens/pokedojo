import { Cause, Chunk, Effect, Exit } from "effect";

export type ErrorStatusMap<E extends Tagged> = Partial<Record<ErrorTag<E>, number>>;

type ErrorTag<E extends Tagged> = E["_tag"];

interface Tagged<T extends string = string> {
  readonly _tag: T;
}

/** Base infrastructure errors mapped for all routes */
const BASE_ERROR_MAP: Readonly<Record<string, number>> = {
  FirestoreConnectionError: 503,
  FirestorePermissionError: 403,
  FirestoreUnknownError: 500,
};

export async function runLoader<A, E extends Tagged>(
  effect: Effect.Effect<A, E, never>,
  errorMap?: ErrorStatusMap<E>,
): Promise<A> {
  const mergedMap: Readonly<Record<string, number>> = { ...BASE_ERROR_MAP, ...errorMap };

  const exit = await Effect.runPromise(
    Effect.gen(function* () {
      return yield* Effect.exit(effect);
    }),
  );

  if (Exit.isSuccess(exit)) {
    return exit.value;
  }

  const failures = Chunk.toReadonlyArray(Cause.failures(exit.cause));
  const firstFailure = failures[0];

  if (firstFailure !== undefined) {
    const tag = firstFailure._tag;
    const status = mergedMap[tag] ?? 500;
    globalThis.console.error(`[runLoader] ${tag}:`, firstFailure);
    // eslint-disable-next-line no-restricted-syntax -- Intentional: React Router requires thrown Response for error boundaries
    throw new Response(tag, { status });
  }

  globalThis.console.error("[runLoader] Unexpected failure:", Cause.pretty(exit.cause));
  // eslint-disable-next-line no-restricted-syntax -- Intentional: React Router requires thrown Response for error boundaries
  throw new Response("Internal Server Error", { status: 500 });
}

export { runLoader as runAction };
