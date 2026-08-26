import type { User } from "firebase/auth";

import { getApps, initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth, signInAnonymously } from "firebase/auth";
import {
  connectFirestoreEmulator,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from "firebase/firestore";

/**
 * Client-only Firebase singletons (auth + Workshop storage).
 *
 * The `.client.ts` suffix keeps this module (and its IndexedDB-backed
 * persistent cache) out of the server bundle. Config values are public
 * by design — isolation is enforced by firestore.rules, not secrecy.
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

export const workshopDb = initializeFirestore(app, {
  localCache: persistentLocalCache({
    tabManager: persistentMultipleTabManager(),
  }),
});

if (import.meta.env.VITE_FIREBASE_EMULATOR === "1") {
  connectAuthEmulator(auth, "http://127.0.0.1:9099", {
    disableWarnings: true,
  });
  connectFirestoreEmulator(workshopDb, "127.0.0.1", 8080);
}

let bootstrap: null | Promise<User> = null;

/**
 * Resolves the current user.
 *
 * Both the auth hook and the workspace store layer need a uid on first
 * paint. Each calling `signInAnonymously` independently races and mints
 * two anonymous users — the store would then write into a workspace the
 * account control never links. Sharing one promise makes the bootstrap
 * single-flight.
 *
 * Once auth has a user, always return that one: after an anonymous guest
 * signs in, a memoized guest would keep the store pointed at the abandoned
 * guest workspace and the visitor's real decks would look missing.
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
    );
  return bootstrap;
}

/** Clears the memoized bootstrap so the next call re-resolves (used on sign-out). */
export function resetAuthBootstrap(): void {
  bootstrap = null;
}
