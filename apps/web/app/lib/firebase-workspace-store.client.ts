import { WorkspaceStore, WorkspaceStoreError } from "@pokedojo/logic";
import { Effect, Layer } from "effect";
import { signInAnonymously } from "firebase/auth";

import { makeFirebaseWorkspaceStore } from "./firebase-workspace-store";
import { workshopAuth, workshopDb } from "./firebase.client";

/**
 * Resolves the current uid, waiting for auth restoration and creating an
 * anonymous session if the visitor has none. Waiting on `authStateReady`
 * prevents a page-load race from minting a fresh anonymous user (and an
 * orphan workspace) while the previous session is still being restored.
 */
const liveUid: Effect.Effect<string, WorkspaceStoreError> = Effect.gen(
  function* () {
    yield* Effect.tryPromise({
      catch: (cause) =>
        new WorkspaceStoreError({ cause, message: "auth state failed to resolve" }),
      try: () => workshopAuth.authStateReady(),
    });
    const existing = workshopAuth.currentUser;
    if (existing !== null) return existing.uid;
    const credential = yield* Effect.tryPromise({
      catch: (cause) =>
        new WorkspaceStoreError({ cause, message: "anonymous sign-in failed" }),
      try: () => signInAnonymously(workshopAuth),
    });
    return credential.user.uid;
  },
);

export const FirebaseWorkspaceStoreLayer = Layer.sync(WorkspaceStore, () =>
  makeFirebaseWorkspaceStore(workshopDb, liveUid),
);
