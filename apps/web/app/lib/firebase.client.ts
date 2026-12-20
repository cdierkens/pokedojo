import type { User } from "firebase/auth";

import { getApps, initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth, signInAnonymously } from "firebase/auth";

/**
 * Client-only Firebase Auth singleton.
 *
 * The browser never touches Firestore — workspace reads and writes go
 * through server loaders/actions, and firestore.rules deny client access.
 * Config values are public by design. The `.client.ts` suffix keeps this
 * module out of the server bundle.
 */

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
};

const existing = getApps();
const app = existing.length > 0 ? existing[0] : initializeApp(firebaseConfig);

export const auth = getAuth(app);

if (import.meta.env.VITE_FIREBASE_EMULATOR === "1") {
  connectAuthEmulator(auth, "http://127.0.0.1:9099", {
    disableWarnings: true,
  });
}

let bootstrap: null | Promise<User> = null;

/**
 * Resolves the current user, creating an anonymous session if there is none.
 *
 * Single-flight so concurrent callers on first paint don't race
 * `signInAnonymously` and mint two guests. Once auth has a user, always
 * return that one so a memoized guest never shadows a signed-in account.
 */
export function ensureUser(): Promise<User> {
  const current = auth.currentUser;
  if (current !== null) return Promise.resolve(current);
  bootstrap ??= auth
    .authStateReady()
    .then(
      () =>
        auth.currentUser ??
        signInAnonymously(auth).then((credential) => credential.user),
    )
    .catch((error: unknown) => {
      bootstrap = null;
      return Promise.reject(error);
    });
  return bootstrap;
}

/** Clears the memoized bootstrap so the next call re-resolves (used on sign-out). */
export function resetAuthBootstrap(): void {
  bootstrap = null;
}
