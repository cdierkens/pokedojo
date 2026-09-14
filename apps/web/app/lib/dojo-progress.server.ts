import { Data, Effect, Option } from "effect";
import { data } from "react-router";

import {
  getVerifiedIdentityStrict,
  type IdentityError,
  type IdentityVerifier,
} from "./auth/identity.server";

/**
 * Identity that dojo/gym progress is keyed on: the verified Firebase uid
 * (anonymous or linked). None for a request with no valid session cookie;
 * a verifier outage fails so it never reads as "no progress".
 */
export const getProgressUid = (
  request: Request,
): Effect.Effect<Option.Option<string>, IdentityError, IdentityVerifier> =>
  getVerifiedIdentityStrict(request).pipe(Effect.map(Option.map((identity) => identity.uid)));

/** Run a progress read for the identified user, or yield `null` for a guest. */
export const loadProgressFor = <A, E, R>(
  uid: Option.Option<string>,
  load: (uid: string) => Effect.Effect<A, E, R>,
): Effect.Effect<A | null, E, R> =>
  Option.match(uid, {
    onNone: () => Effect.succeed(null),
    onSome: load,
  });

export interface ProgressWriteFailure {
  readonly error: { readonly message: string };
  readonly ok: false;
}

/** Who a progress write is for, or the inline failure the action should return instead. */
export type ProgressWriter =
  | { readonly failure: null; readonly uid: string }
  | { readonly failure: ProgressWriteFailureResult; readonly uid: null };

type ProgressWriteFailureResult = ReturnType<typeof data<ProgressWriteFailure>>;

/** Not enough graduated katas for the belt's Gym Leader; mapped to 403. */
export class GymLeaderLockedError extends Data.TaggedError("GymLeaderLockedError")<{
  readonly beltSlug: string;
}> {}

/** Belt has no Gym Leader configured; mapped to 404. */
export class GymLeaderMissingError extends Data.TaggedError("GymLeaderMissingError")<{
  readonly beltSlug: string;
}> {}

/** Kata beyond the user's `highestUnlocked`; mapped to 403 by the route. */
export class KataLockedError extends Data.TaggedError("KataLockedError")<{
  readonly kataSlug: string;
}> {}

const writeFailure = (message: string, status: number): ProgressWriteFailureResult =>
  data({ error: { message }, ok: false }, { status });

/**
 * Resolve the uid a progress action writes under. A guest or a verifier
 * outage yields an inline failure (401 / 503) so the client shows a toast
 * instead of the route error boundary — progress is never worth a crash.
 */
export const identifyProgressWriter = (
  request: Request,
): Effect.Effect<ProgressWriter, never, IdentityVerifier> =>
  getProgressUid(request).pipe(
    Effect.map(
      Option.match({
        onNone: (): ProgressWriter => ({
          failure: writeFailure("Sign in to save your progress", 401),
          uid: null,
        }),
        onSome: (uid): ProgressWriter => ({ failure: null, uid }),
      }),
    ),
    Effect.catchTag("IdentityError", (error) =>
      Effect.as(
        Effect.logWarning(`progress: verifier unavailable: ${error.message}`),
        { failure: writeFailure("Couldn't save your progress right now", 503), uid: null },
      ),
    ),
  );
