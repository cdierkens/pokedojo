import { WorkspaceStore } from "@pokedojo/logic";
import { Effect } from "effect";

import { IndexedDbWorkspaceStoreLayer } from "./indexeddb-workspace-store";

/**
 * Runs a workshop Effect on the client, providing the IndexedDB layer.
 * Callers write programs against the `WorkspaceStore` service and let
 * this helper wire the browser-only implementation at the edge.
 */
export function runWorkshop<A, E>(
  effect: Effect.Effect<A, E, WorkspaceStore>,
): Promise<A> {
  return Effect.runPromise(effect.pipe(Effect.provide(IndexedDbWorkspaceStoreLayer)));
}
