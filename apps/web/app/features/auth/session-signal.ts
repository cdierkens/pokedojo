/**
 * Broadcast for the state of the server session cookie exchange.
 *
 * Server loaders read the workspace keyed by the cookie's uid, so a page
 * rendered before the cookie existed (first visit, sign-in, sign-out) must
 * revalidate once the exchange succeeds — and say so if it fails.
 * `onIdTokenChanged` fires too early for that (the cookie only lands after
 * the POST completes), hence this dedicated signal. Framework-free so it is
 * safe on the server, where it simply never fires.
 */

export interface SessionSyncState {
  readonly status: "failed" | "pending" | "synced";
  /** The uid whose cookie is live; null until the first successful exchange. */
  readonly uid: null | string;
}

type Listener = (state: SessionSyncState) => void;

const INITIAL: SessionSyncState = { status: "pending", uid: null };

const listeners = new Set<Listener>();
let current: SessionSyncState = INITIAL;

export const getSessionSyncState = (): SessionSyncState => current;

export const notifySessionSynced = (uid: string): void => {
  publish({ status: "synced", uid });
};

/** A failed exchange keeps the last synced uid, if any — that cookie is still live. */
export const notifySessionSyncFailed = (): void => {
  publish({ status: "failed", uid: current.uid });
};

export const subscribeSessionSync = (listener: Listener): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Test hook. */
export const resetSessionSyncState = (): void => {
  current = INITIAL;
  listeners.clear();
};

function publish(next: SessionSyncState): void {
  current = next;
  for (const listener of listeners) listener(next);
}
