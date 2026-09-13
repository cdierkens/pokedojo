import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { notifySessionSynced, notifySessionSyncFailed, resetSessionSyncState } from "~/features/auth/session-signal";

import { useWorkspaceSession } from "./useWorkspaceSession";

const revalidate = vi.fn(() => Promise.resolve());
vi.mock("react-router", () => ({
  useRevalidator: () => ({ revalidate, state: "idle" }),
}));

afterEach(() => {
  resetSessionSyncState();
  revalidate.mockClear();
});

describe("useWorkspaceSession", () => {
  it("is connecting before any exchange and does not revalidate", () => {
    const { result } = renderHook(() => useWorkspaceSession(null));
    expect(result.current).toBe("connecting");
    expect(revalidate).not.toHaveBeenCalled();
  });

  it("revalidates once the cookie lands for a page loaded without a session", () => {
    renderHook(() => useWorkspaceSession(null));
    act(() => notifySessionSynced("alice"));
    expect(revalidate).toHaveBeenCalledTimes(1);
  });

  it("is ready and stays quiet when the loader already saw the synced uid", () => {
    notifySessionSynced("alice");
    const { result } = renderHook(() => useWorkspaceSession("alice"));
    expect(result.current).toBe("ready");
    expect(revalidate).not.toHaveBeenCalled();
  });

  it("revalidates when the session moves to a different uid", () => {
    notifySessionSynced("alice");
    renderHook(() => useWorkspaceSession("alice"));
    act(() => notifySessionSynced("bob"));
    expect(revalidate).toHaveBeenCalledTimes(1);
  });

  it("reports failure when the exchange fails before any session existed", () => {
    const { result } = renderHook(() => useWorkspaceSession(null));
    act(() => notifySessionSyncFailed());
    expect(result.current).toBe("failed");
    expect(revalidate).not.toHaveBeenCalled();
  });
});
