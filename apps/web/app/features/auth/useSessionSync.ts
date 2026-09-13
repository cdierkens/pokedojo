import { useSyncExternalStore } from "react";

import type { SessionSyncState } from "./session-signal";

import { getSessionSyncState, subscribeSessionSync } from "./session-signal";

const SERVER_STATE: SessionSyncState = { status: "pending", uid: null };
const getServerSnapshot = (): SessionSyncState => SERVER_STATE;

/** State of the server session cookie exchange; `uid` is the identity the server now recognises. */
export function useSessionSync(): SessionSyncState {
  return useSyncExternalStore(subscribeSessionSync, getSessionSyncState, getServerSnapshot);
}
