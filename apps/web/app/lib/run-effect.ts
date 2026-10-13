import { Cause, Chunk, Effect, Exit } from "effect";

import { TracingRuntime } from "./tracing.server";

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
  IdentityError: 503,
  SyncedLogStoreError: 503,
  WorkspaceStoreError: 503,
};

export interface RunOptions<E extends Tagged> {
  readonly errorMap?: ErrorStatusMap<E>;
  readonly spanName?: string;
}

export async function runLoader<A, E extends Tagged>(
  effect: Effect.Effect<A, E, never>,
  options?: RunOptions<E>,
): Promise<A> {
  const mergedMap: Readonly<Record<string, number>> = { ...BASE_ERROR_MAP, ...options?.errorMap };

  // Wrap in root span if name provided
  const traced = options?.spanName
    ? effect.pipe(Effect.withSpan(options.spanName))
    : effect;

  const exit = await TracingRuntime.runPromise(
    Effect.gen(function* () {
      return yield* Effect.exit(traced);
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
