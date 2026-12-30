import type { SyncedLogStore, SyncedLogStoreError, WorkspaceStore, WorkspaceStoreError } from "@pokedojo/logic";

import { SyncedLogStoreLive, WorkspaceStoreLive } from "@pokedojo/db";
import { Data, Effect, Layer, Option, Schema } from "effect";
import { data } from "react-router";

import type { IdentityError, IdentityVerifier } from "./auth/identity.server";
import type { ErrorStatusMap } from "./run-effect";

import { getVerifiedIdentityStrict, IdentityVerifierLive } from "./auth/identity.server";
import { isSameOrigin } from "./auth/session-handler.server";
import { MAX_REQUEST_BODY_BYTES } from "./request-body";
import { runAction, runLoader } from "./run-effect";

export type ActionFailureReason = "forbidden" | "invalid" | "not-found" | "too-large" | "unauthenticated" | "unprocessable";

export type ActionField = "decklistText" | "format" | "rulesetId" | "rulesetLabel";

/** Upper bound on a mutation body; a workshop backup is well under this. */
export const MAX_MUTATION_BODY_BYTES = MAX_REQUEST_BODY_BYTES;

/**
 * Outcome of a workshop mutation, returned as action data rather than thrown
 * so `useFetcher` callers can roll back optimistic UI and show the message
 * inline. Infra failures (store, verifier) still throw to the ErrorBoundary.
 */
export type ActionResult<A> =
  | {
      readonly error: string;
      readonly field?: ActionField;
      readonly ok: false;
      readonly reason: ActionFailureReason;
      readonly status: number;
    }
  | { readonly ok: true; readonly value: A };

export interface WorkspaceLoad<A> {
  readonly data: A;
  /** The uid the workspace was read for; null when the request carried no valid session. */
  readonly sessionUid: null | string;
}

interface Tagged {
  readonly _tag: string;
}

/** Malformed or missing form fields; the client sent something the schema rejects. */
export class InvalidFormError extends Data.TaggedError("InvalidFormError")<{
  readonly message: string;
}> {}

/**
 * Run a `WorkspaceStore` program against the workspace of the request's
 * verified uid. A request with no valid session (first visit before the
 * client has exchanged its token, or an expired cookie) gets `guest` back
 * instead of anyone's data; the client revalidates once the exchange lands.
 * An unavailable verifier fails rather than degrading to guest, so an auth
 * outage never reads as an empty workspace.
 */
export const loadWorkspaceEffect = <A, E, StoreError>(
  request: Request,
  program: Effect.Effect<A, E, WorkspaceStore>,
  guest: A,
  storeFor: (uid: string) => Layer.Layer<WorkspaceStore, StoreError>,
): Effect.Effect<WorkspaceLoad<A>, E | IdentityError | StoreError, IdentityVerifier> =>
  getVerifiedIdentityStrict(request).pipe(
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.succeed<WorkspaceLoad<A>>({ data: guest, sessionUid: null }),
        onSome: ({ uid }) =>
          program.pipe(
            Effect.provide(storeFor(uid)),
            Effect.map((data): WorkspaceLoad<A> => ({ data, sessionUid: uid })),
          ),
      }),
    ),
  );

export const failure = (
  reason: ActionFailureReason,
  error: string,
  field?: ActionField,
): ActionResult<never> => ({
  error,
  ...(field === undefined ? {} : { field }),
  ok: false,
  reason,
  status: FAILURE_STATUS[reason],
});

const FAILURE_STATUS: Readonly<Record<ActionFailureReason, number>> = {
  forbidden: 403,
  invalid: 400,
  "not-found": 404,
  "too-large": 413,
  unauthenticated: 401,
  unprocessable: 422,
};

/** Decode form fields with a schema; the error is an `InvalidFormError` the action reports as 400. */
export const decodeForm = <A, I extends Record<string, unknown>>(
  form: FormData,
  schema: Schema.Schema<A, I>,
): Effect.Effect<A, InvalidFormError> =>
  Schema.decodeUnknown(schema)(Object.fromEntries(form.entries())).pipe(
    Effect.mapError((error) => new InvalidFormError({ message: error.message })),
  );

/**
 * Gate a mutation before its body is read: refuse cross-site requests,
 * oversized bodies and requests with no session. Returns the verified uid.
 * Cheap checks run first so a rejected request never costs a body parse or
 * a Firestore read.
 */
export const authorizeMutationEffect = (
  request: Request,
): Effect.Effect<ActionResult<string>, IdentityError, IdentityVerifier> =>
  Effect.gen(function* () {
    if (!isSameOrigin(request)) return failure("forbidden", "Cross-site request refused");
    const declared = Number(request.headers.get("content-length") ?? "0");
    if (declared > MAX_MUTATION_BODY_BYTES) return failure("too-large", "That request is too large.");
    const identity = yield* getVerifiedIdentityStrict(request);
    if (Option.isNone(identity)) {
      return failure("unauthenticated", "Your session has expired. Reload the page and try again.");
    }
    return { ok: true, value: identity.value.uid };
  });

/** The uid-bound stores every workshop mutation runs against. */
export type WorkshopStores = SyncedLogStore | WorkspaceStore;

export const workshopStoresLive = (uid: string): Layer.Layer<WorkshopStores, SyncedLogStoreError | WorkspaceStoreError> =>
  Layer.merge(WorkspaceStoreLive(uid), SyncedLogStoreLive(uid));

/**
 * Run a store program against `uid`'s workspace. `onError` turns
 * the program's own failures into inline results; anything it leaves
 * undefined propagates to the ErrorBoundary.
 */
export const runMutationEffect = <A, E, R, StoreError>(
  uid: string,
  program: Effect.Effect<A, E, R>,
  storeFor: (uid: string) => Layer.Layer<R, StoreError>,
  onError: (error: E | StoreError) => ActionResult<never> | undefined,
): Effect.Effect<ActionResult<A>, E | StoreError> =>
  program.pipe(
    Effect.provide(storeFor(uid)),
    Effect.map((value): ActionResult<A> => ({ ok: true, value })),
    Effect.catchAll((error) => {
      const handled = onError(error);
      return handled === undefined ? Effect.fail(error) : Effect.succeed(handled);
    }),
  );

/** `authorizeMutationEffect` then `runMutationEffect`, for callers that hold no body. */
export const mutateWorkspaceEffect = <A, E, R, StoreError>(
  request: Request,
  program: Effect.Effect<A, E, R>,
  storeFor: (uid: string) => Layer.Layer<R, StoreError>,
  onError: (error: E | StoreError) => ActionResult<never> | undefined,
): Effect.Effect<ActionResult<A>, E | IdentityError | StoreError, IdentityVerifier> =>
  authorizeMutationEffect(request).pipe(
    Effect.flatMap((auth) => (auth.ok ? runMutationEffect(auth.value, program, storeFor, onError) : Effect.succeed(auth))),
  );

/** Action helper: authorize before touching the body. Returns the uid or an inline failure. */
export function authorizeMutation(request: Request): Promise<ActionResult<string>> {
  return runAction(authorizeMutationEffect(request).pipe(Effect.provide(IdentityVerifierLive)), {
    spanName: "workshop.authorize",
  });
}

export function loadWorkspace<A, E extends Tagged>(
  request: Request,
  program: Effect.Effect<A, E, WorkspaceStore>,
  options: {
    readonly errorMap?: ErrorStatusMap<E>;
    readonly guest: A;
    readonly spanName: string;
  },
): Promise<WorkspaceLoad<A>> {
  const effect = loadWorkspaceEffect(request, program, options.guest, WorkspaceStoreLive).pipe(
    Effect.provide(IdentityVerifierLive),
  );
  // IdentityError and WorkspaceStoreError map to 503 via runLoader's base map.
  const errorMap: ErrorStatusMap<E | IdentityError | WorkspaceStoreError> | undefined = options.errorMap;
  return runLoader(effect, { errorMap, spanName: options.spanName });
}

/** Wrap an `ActionResult` as action data carrying the matching HTTP status. */
export function respond<A>(result: ActionResult<A>) {
  return data(result, { status: result.ok ? 200 : result.status });
}

/** Action helper: run a write program for an authorized uid. */
export function runMutation<A, E extends Tagged>(
  uid: string,
  program: Effect.Effect<A, E, WorkshopStores>,
  options: {
    readonly onError: (error: E | SyncedLogStoreError | WorkspaceStoreError) => ActionResult<never> | undefined;
    readonly spanName: string;
  },
): Promise<ActionResult<A>> {
  return runAction(runMutationEffect(uid, program, workshopStoresLive, options.onError), { spanName: options.spanName });
}
