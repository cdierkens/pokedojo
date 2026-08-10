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
  sendSignInLinkToEmail,
  signInWithCredential,
  signInWithEmailLink,
  signInWithPopup,
  signOut,
} from "firebase/auth";
import { useCallback, useEffect, useState } from "react";

import {
  ensureWorkshopUser,
  resetWorkshopUserBootstrap,
  workshopAuth,
} from "~/lib/firebase.client";

export class WorkshopAuthError extends Data.TaggedError("WorkshopAuthError")<{
  readonly cause?: unknown;
  readonly message: string;
}> {}

const EMAIL_FOR_LINK_KEY = "pokedojo-workshop-email-for-link";

/** Firebase codes meaning "this identity already belongs to another user". */
const LINK_REJECTED_CODES = new Set([
  "auth/credential-already-in-use",
  "auth/email-already-in-use",
]);

export interface WorkshopAuth {
  readonly emailLinkSent: boolean;
  readonly error: null | WorkshopAuthError;
  readonly linkGoogle: () => void;
  readonly sendEmailLink: (email: string) => void;
  readonly signOutUser: () => void;
  readonly status: WorkshopAuthStatus;
  readonly user: null | User;
}

export type WorkshopAuthStatus = "anonymous" | "loading" | "signed-in";

/**
 * Workshop auth state. Anonymous-first: any visitor without a session gets
 * an anonymous account (same uid the workspace store writes under). Linking
 * Google or an email link upgrades the account in place — the uid, and
 * therefore the workspace, is preserved.
 */
export function useWorkshopAuth(): WorkshopAuth {
  const [user, setUser] = useState<null | User>(null);
  const [error, setError] = useState<null | WorkshopAuthError>(null);
  const [emailLinkSent, setEmailLinkSent] = useState(false);

  const run = useCallback(
    (effect: Effect.Effect<unknown, WorkshopAuthError>) => {
      void Effect.runPromise(
        effect.pipe(
          Effect.catchAll((failure) =>
            Effect.sync(() => {
              setError(failure);
            }),
          ),
        ),
      );
    },
    [],
  );

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(workshopAuth, (next) => {
      setUser(next);
      if (next === null) {
        run(
          authAction(
            () => ensureWorkshopUser(),
            "anonymous sign-in failed",
          ),
        );
      }
    });
    return unsubscribe;
  }, [run]);

  useEffect(() => {
    if (!isSignInWithEmailLink(workshopAuth, window.location.href)) return;
    const email = window.localStorage.getItem(EMAIL_FOR_LINK_KEY);
    if (email === null) return;
    // Resolve the bootstrap first: on a cold load `currentUser` is still
    // null here, and skipping the wait would sign the visitor into a brand
    // new account instead of upgrading their guest workspace in place.
    const complete = authAction(async () => {
      const current = await ensureWorkshopUser();
      if (current.isAnonymous) {
        return await linkWithCredential(
          current,
          EmailAuthProvider.credentialWithLink(email, window.location.href),
        );
      }
      return await signInWithEmailLink(workshopAuth, email, window.location.href);
    }, "completing email sign-in failed");
    run(
      complete.pipe(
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
              () => signInWithEmailLink(workshopAuth, email, window.location.href),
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
      ),
    );
  }, [run]);

  const linkGoogle = useCallback(() => {
    setError(null);
    const provider = new GoogleAuthProvider();
    const current = workshopAuth.currentUser;
    const attempt = current?.isAnonymous
      ? authAction(() => linkWithPopup(current, provider), "Google sign-in failed")
      : authAction(
          () => signInWithPopup(workshopAuth, provider),
          "Google sign-in failed",
        );
    run(
      attempt.pipe(
        Effect.catchAll((failure) => {
          // Linking fails when the Google account already owns another user;
          // fall back to signing in as that user instead.
          if (
            failure.cause instanceof FirebaseError &&
            failure.cause.code === "auth/credential-already-in-use"
          ) {
            const credential = GoogleAuthProvider.credentialFromError(
              failure.cause,
            );
            if (credential !== null) {
              return authAction(
                () => signInWithCredential(workshopAuth, credential),
                "Google sign-in failed",
              );
            }
          }
          return Effect.fail(failure);
        }),
      ),
    );
  }, [run]);

  const sendEmailLink = useCallback(
    (email: string) => {
      setError(null);
      run(
        authAction(
          () =>
            sendSignInLinkToEmail(workshopAuth, email, {
              handleCodeInApp: true,
              url: `${window.location.origin}/toolbelt/workshop`,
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
    resetWorkshopUserBootstrap();
    run(authAction(() => signOut(workshopAuth), "sign-out failed"));
  }, [run]);

  const status: WorkshopAuthStatus =
    user === null ? "loading" : user.isAnonymous ? "anonymous" : "signed-in";

  return { emailLinkSent, error, linkGoogle, sendEmailLink, signOutUser, status, user };
}

function authAction<A>(run: () => Promise<A>, message: string) {
  return Effect.tryPromise({
    catch: (cause) => new WorkshopAuthError({ cause, message }),
    try: run,
  });
}
