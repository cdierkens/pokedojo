import { WorkspaceStore, WorkspaceStoreError } from "@pokedojo/logic";
import { Effect, Layer } from "effect";

import { makeFirebaseWorkspaceStore } from "./firebase-workspace-store";
import { ensureWorkshopUser, workshopDb } from "./firebase.client";

/**
 * Resolves the current uid, waiting for auth restoration and creating an
 * anonymous session if the visitor has none. The shared single-flight
 * bootstrap keeps this from racing the auth hook and minting a second
 * anonymous user, which would orphan the workspace this store writes to.
 */
const liveUid: Effect.Effect<string, WorkspaceStoreError> = Effect.tryPromise({
  catch: (cause) =>
    new WorkspaceStoreError({ cause, message: "anonymous sign-in failed" }),
  try: () => ensureWorkshopUser().then((user) => user.uid),
});

export const FirebaseWorkspaceStoreLayer = Layer.sync(WorkspaceStore, () =>
  makeFirebaseWorkspaceStore(workshopDb, liveUid),
);
