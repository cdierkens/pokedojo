import { WorkspaceStore } from "@pokedojo/logic";
import { Effect } from "effect";

import { FirebaseWorkspaceStoreLayer } from "./firebase-workspace-store.client";

/**
 * Runs a workshop Effect on the client, providing the Firestore-backed
 * layer (offline-first via the Firebase client cache). Callers write
 * programs against the `WorkspaceStore` service and let this helper wire
 * the browser-only implementation at the edge.
 */
export function runWorkshop<A, E>(
  effect: Effect.Effect<A, E, WorkspaceStore>,
): Promise<A> {
  return Effect.runPromise(effect.pipe(Effect.provide(FirebaseWorkspaceStoreLayer)));
}
