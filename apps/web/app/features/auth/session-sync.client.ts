import type { User } from "firebase/auth";

import { Data, Effect } from "effect";

import { notifySessionSynced, notifySessionSyncFailed } from "./session-signal";

export class SessionSyncError extends Data.TaggedError("SessionSyncError")<{
  readonly cause?: unknown;
  readonly message: string;
}> {}

const SESSION_URL = "/auth/session";

const request = (init: RequestInit, message: string) =>
  Effect.tryPromise({
    catch: (cause) => new SessionSyncError({ cause, message }),
    try: () => fetch(SESSION_URL, { credentials: "same-origin", ...init }),
  }).pipe(
    Effect.flatMap((response) =>
      response.ok
        ? Effect.void
        : // Read the error body: an unread body keeps the request open in the browser.
          Effect.promise(() => response.text().catch(() => "")).pipe(
            Effect.flatMap((detail) =>
              Effect.fail(
                new SessionSyncError({
                  message: `${message}: HTTP ${response.status}${detail ? ` ${detail}` : ""}`,
                }),
              ),
            ),
          ),
    ),
  );

/**
 * Exchange the user's current ID token for the httpOnly session cookie.
 * Called on every `onIdTokenChanged` tick, so Firebase's hourly token refresh
 * also refreshes the server session well before its 14-day expiry.
 */
export const syncSessionCookie = (user: User): Effect.Effect<void, SessionSyncError> =>
  Effect.tryPromise({
    catch: (cause) => new SessionSyncError({ cause, message: "getIdToken failed" }),
    try: () => user.getIdToken(),
  }).pipe(
    Effect.flatMap((idToken) =>
      request(
        {
          body: JSON.stringify({ idToken }),
          headers: { "Content-Type": "application/json" },
          method: "POST",
        },
        "session exchange failed",
      ),
    ),
    Effect.tap(() => Effect.sync(() => notifySessionSynced(user.uid))),
    Effect.tapError(() => Effect.sync(() => notifySessionSyncFailed())),
  );

export const clearSessionCookie = (): Effect.Effect<void, SessionSyncError> =>
  request({ method: "DELETE" }, "session clear failed");
