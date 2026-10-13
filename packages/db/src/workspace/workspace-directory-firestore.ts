/**
 * Ops-only `WorkspaceDirectory` over the admin Firestore client. Workspace
 * docs may not exist (a workspace can be only subcollections), so it uses
 * `listDocuments`, which also returns those missing parents.
 */
import type { Firestore } from "@google-cloud/firestore";
import type { WorkspaceDirectoryService } from "@pokedojo/logic";

import { WorkspaceDirectory, WorkspaceStoreError } from "@pokedojo/logic";
import { Effect, Layer } from "effect";

import { FirestoreClient, FirestoreClientLive } from "../firestore-client.js";
import { isValidWorkspaceUid } from "./workspace-store-firestore.js";

export const makeFirestoreWorkspaceDirectory = (db: Firestore): WorkspaceDirectoryService => ({
  listUids: Effect.tryPromise({
    catch: (cause) => new WorkspaceStoreError({ cause, message: "listUids failed" }),
    try: () => db.collection("workspaces").listDocuments(),
  }).pipe(
    Effect.map((refs) => refs.map((ref) => ref.id).filter(isValidWorkspaceUid)),
    Effect.withSpan("db.workspace.listUids"),
  ),
});

export const WorkspaceDirectoryLayer = Layer.effect(
  WorkspaceDirectory,
  Effect.map(FirestoreClient, ({ db }) => makeFirestoreWorkspaceDirectory(db)),
);

export const WorkspaceDirectoryLive = WorkspaceDirectoryLayer.pipe(Layer.provide(FirestoreClientLive));
