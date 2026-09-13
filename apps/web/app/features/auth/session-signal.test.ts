import { afterEach, describe, expect, it, vi } from "vitest";

import {
  getSessionSyncState,
  notifySessionSynced,
  notifySessionSyncFailed,
  resetSessionSyncState,
  subscribeSessionSync,
} from "./session-signal";

afterEach(() => {
  resetSessionSyncState();
});

describe("session-signal", () => {
  it("starts pending with no uid", () => {
    expect(getSessionSyncState()).toEqual({ status: "pending", uid: null });
  });

  it("notifies subscribers and exposes the synced uid to late subscribers", () => {
    const listener = vi.fn();
    subscribeSessionSync(listener);
    notifySessionSynced("alice");
    expect(listener).toHaveBeenCalledWith({ status: "synced", uid: "alice" });
    expect(getSessionSyncState()).toEqual({ status: "synced", uid: "alice" });
  });

  it("keeps the last synced uid when a later exchange fails", () => {
    notifySessionSynced("alice");
    notifySessionSyncFailed();
    expect(getSessionSyncState()).toEqual({ status: "failed", uid: "alice" });
  });

  it("stops notifying after unsubscribe", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeSessionSync(listener);
    unsubscribe();
    notifySessionSynced("alice");
    expect(listener).not.toHaveBeenCalled();
  });
});
