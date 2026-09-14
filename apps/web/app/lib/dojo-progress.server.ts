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

/** Inline action failure for a progress write with no identified user. */
export const unauthenticatedProgressResult = () =>
  data(
    { error: { message: "Sign in to save your progress" }, ok: false },
    { status: 401 },
  );
