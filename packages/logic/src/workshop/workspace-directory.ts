import { Context, type Effect } from "effect";

import type { WorkspaceStoreError } from "./workspace-store.js";

/** Cross-workspace listing for ops jobs (backfills); app paths stay uid-bound via `WorkspaceStore`. */
export interface WorkspaceDirectoryService {
  /** Uids of every workspace, including ones that hold only subcollections. */
  readonly listUids: Effect.Effect<readonly string[], WorkspaceStoreError>;
}

export class WorkspaceDirectory extends Context.Tag("WorkspaceDirectory")<
  WorkspaceDirectory,
  WorkspaceDirectoryService
>() {}
