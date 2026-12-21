import type { User } from "firebase/auth";

import { Data, Effect } from "effect";
import { FirebaseError } from "firebase/app";
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  isSignInWithEmailLink,
  linkWithCredential,
  linkWithPopup,
  onAuthStateChanged,
  onIdTokenChanged,
  sendSignInLinkToEmail,
  signInWithCredential,
  signInWithEmailLink,
  signInWithPopup,
  signOut,
} from "firebase/auth";
import { useCallback, useEffect, useState } from "react";

import { track } from "~/lib/analytics";
import { auth, ensureUser, resetAuthBootstrap } from "~/lib/firebase.client";

import { clearSessionCookie, syncSessionCookie } from "./session-sync.client";

export class AuthError extends Data.TaggedError("AuthError")<{
  readonly cause?: unknown;
  readonly message: string;
}> {}

const EMAIL_FOR_LINK_KEY = "pokedojo-workshop-email-for-link";

/** Firebase codes meaning "this identity already belongs to another user". */
const LINK_REJECTED_CODES = new Set([
  "auth/credential-already-in-use",
  "auth/email-already-in-use",
]);

export interface AuthState {
  readonly emailLinkSent: boolean;
  readonly error: AuthError | null;
  readonly linkGoogle: () => void;
  readonly pending: boolean;
  readonly sendEmailLink: (email: string) => void;
  readonly signOutUser: () => void;
  readonly status: AuthStatus;
  readonly user: null | User;
}

export type AuthStatus = "anonymous" | "loading" | "signed-in";

let emailLinkCompletion: null | Promise<AuthError | null> = null;

/** Clears the memoized email-link completion so tests can start fresh. */
export function resetEmailLinkCompletion(): void {
  emailLinkCompletion = null;
}

/**
 * Site-wide auth state. Anonymous-first: any visitor without a session gets
 * an anonymous account (same uid the workspace store writes under). Linking
 * Google or an email link upgrades the account in place — the uid, and
 * therefore the workspace, is preserved.
 */
export function useAuth(): AuthState {
  const [user, setUser] = useState<null | User>(null);
  const [error, setError] = useState<AuthError | null>(null);
  const [emailLinkSent, setEmailLinkSent] = useState(false);
  const [inflight, setInflight] = useState(0);

  const run = useCallback((effect: Effect.Effect<unknown, AuthError>) => {
    setInflight((n) => n + 1);
    void Effect.runPromise(
      effect.pipe(
        Effect.match({
          onFailure: (failure) => setError(failure),
          onSuccess: () => setError(null),
        }),
      ),
    ).finally(() => {
      setInflight((n) => n - 1);
    });
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (next) => {
      setUser(next);
      if (next === null) {
        run(authAction(() => ensureUser(), "anonymous sign-in failed"));
      }
    });
    return unsubscribe;
  }, [run]);

  // Keep the httpOnly server session in step with the Firebase user. Fires
  // on load, sign-in/link/sign-out and the hourly token refresh. A failed
  // exchange is logged, not surfaced: the visitor is still signed in
  // client-side and the next tick retries.
  useEffect(() => {
    const unsubscribe = onIdTokenChanged(auth, (next) => {
      if (next === null) return;
      void Effect.runPromise(
        syncSessionCookie(next).pipe(
          Effect.catchAll((failure) => Effect.logWarning(`auth: ${failure.message}`)),
        ),
      );
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!isSignInWithEmailLink(auth, window.location.href)) return;
    const email = window.localStorage.getItem(EMAIL_FOR_LINK_KEY);
    if (email === null) return;
    const href = window.location.href;
    run(
      Effect.tryPromise({
        catch: (cause) => new AuthError({ cause, message: "completing email sign-in failed" }),
        try: () => completeEmailLinkOnce(email, href),
      }).pipe(
        Effect.flatMap((failure) => (failure === null ? Effect.void : Effect.fail(failure))),
        Effect.tap(() => Effect.sync(() => track("sign-in", { method: "email-link" }))),
      ),
    );
  }, [run]);

  const linkGoogle = useCallback(() => {
    setError(null);
    const provider = new GoogleAuthProvider();
    const current = auth.currentUser;
    const attempt = current?.isAnonymous
      ? authAction(() => linkWithPopup(current, provider), "Google sign-in failed")
      : authAction(() => signInWithPopup(auth, provider), "Google sign-in failed");
    run(
      attempt.pipe(
        Effect.catchAll((failure) => {
          // Linking fails when the Google identity already owns another
          // user — either the same Google credential is already linked
          // elsewhere (credential-already-in-use), or the Google account's
          // email already belongs to a different, non-anonymous user, e.g.
          // one created earlier via the email link (email-already-in-use).
          // Either way, Firebase attaches the OAuth credential to the error
          // so we can sign into that existing account instead of leaving
          // the visitor stuck on a failed link.
          if (
            failure.cause instanceof FirebaseError &&
            LINK_REJECTED_CODES.has(failure.cause.code)
          ) {
            const credential = GoogleAuthProvider.credentialFromError(failure.cause);
            if (credential !== null) {
              return authAction(
                () => signInWithCredential(auth, credential),
                "Google sign-in failed",
              );
            }
          }
          return Effect.fail(failure);
        }),
        Effect.tap(() => Effect.sync(() => track("sign-in", { method: "google" }))),
      ),
    );
  }, [run]);

  const sendEmailLink = useCallback(
    (email: string) => {
      setError(null);
      run(
        authAction(
          () =>
            sendSignInLinkToEmail(auth, email, {
              handleCodeInApp: true,
              url: `${window.location.origin}/account`,
            }),
          "sending sign-in link failed",
        ).pipe(
          Effect.tap(() =>
            Effect.sync(() => {
              window.localStorage.setItem(EMAIL_FOR_LINK_KEY, email);
              setEmailLinkSent(true);
            }),
          ),
        ),
      );
    },
    [run],
  );

  const signOutUser = useCallback(() => {
    setError(null);
    resetAuthBootstrap();
    // Clear the server session first; if that fails, stay signed in rather
    // than leave a live httpOnly session behind a signed-out client. The
    // anonymous user minted after sign-out gets a fresh cookie of its own.
    run(
      clearSessionCookie().pipe(
        Effect.mapError((failure) => new AuthError({ cause: failure, message: "sign-out failed" })),
        Effect.andThen(authAction(() => signOut(auth), "sign-out failed")),
      ),
    );
  }, [run]);

  const status: AuthStatus =
    user === null
      ? error === null
        ? "loading"
        : "anonymous"
      : user.isAnonymous
        ? "anonymous"
        : "signed-in";

  return {
    emailLinkSent,
    error,
    linkGoogle,
    pending: inflight > 0,
    sendEmailLink,
    signOutUser,
    status,
    user,
  };
}

function authAction<A>(run: () => Promise<A>, message: string) {
  return Effect.tryPromise({
    catch: (cause) => new AuthError({ cause, message }),
    try: run,
  });
}

/**
 * Completes an email sign-in link at most once per page load. Every `useAuth`
 * consumer (header, route) shares the same attempt: otherwise the first
 * consumer consumes the one-time link and the next fails with a stale error.
 */
function completeEmailLinkOnce(email: string, href: string): Promise<AuthError | null> {
  emailLinkCompletion ??= Effect.runPromise(
    // Resolve the bootstrap first: on a cold load `currentUser` is still
    // null here, and skipping the wait would sign the visitor into a brand
    // new account instead of upgrading their guest workspace in place.
    authAction(async () => {
      const current = await ensureUser();
      if (current.isAnonymous) {
        return await linkWithCredential(
          current,
          EmailAuthProvider.credentialWithLink(email, href),
        );
      }
      return await signInWithEmailLink(auth, email, href);
    }, "completing email sign-in failed").pipe(
      Effect.catchAll((failure) => {
        // The anonymous bootstrap runs on page load, so every sign-in from
        // a fresh browser attempts a link first. When the email already
        // owns an account the link is rejected — sign into it instead of
        // leaving the visitor stranded as a guest. Firebase reports this
        // as email-already-in-use (server EMAIL_EXISTS) for an email-link
        // credential, and credential-already-in-use for OAuth ones.
        if (
          failure.cause instanceof FirebaseError &&
          LINK_REJECTED_CODES.has(failure.cause.code)
        ) {
          return authAction(
            () => signInWithEmailLink(auth, email, href),
            "completing email sign-in failed",
          );
        }
        return Effect.fail(failure);
      }),
      Effect.tap(() =>
        Effect.sync(() => {
          window.localStorage.removeItem(EMAIL_FOR_LINK_KEY);
        }),
      ),
      Effect.match({
        onFailure: (failure) => failure,
        onSuccess: () => null,
      }),
    ),
  );
  return emailLinkCompletion;
}
