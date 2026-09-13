import { useEffect } from "react";
import { useRevalidator } from "react-router";

import { useSessionSync } from "~/features/auth/useSessionSync";

export type WorkspaceSessionStatus = "connecting" | "failed" | "ready";

/**
 * Reconcile the uid the page was loaded for with the uid the server session
 * now belongs to. Re-runs the loaders when they differ (first visit rendered
 * before any cookie existed, sign-in, sign-out); a loader that already saw
 * the synced uid triggers nothing.
 *
 * Returns what to render while the page has no session yet: `ready` once
 * the loader ran with a session, `connecting` while the exchange is in
 * flight, `failed` if it errored — so the page never shows a false empty
 * or not-found state.
 */
export function useWorkspaceSession(sessionUid: null | string): WorkspaceSessionStatus {
  const sync = useSessionSync();
  const { revalidate } = useRevalidator();

  useEffect(() => {
    if (sync.uid === null || sync.uid === sessionUid) return;
    void revalidate();
  }, [revalidate, sessionUid, sync.uid]);

  if (sessionUid !== null) return "ready";
  return sync.status === "failed" ? "failed" : "connecting";
}
