import { render, screen } from "@testing-library/react";
import { createRoutesStub, useLocation } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import { notifySessionSynced, resetSessionSyncState } from "~/features/auth/session-signal";

/**
 * A fresh device can hit a lock 403 before its auth cookie exists. The kata
 * and gym-leader ErrorBoundaries must re-run the loader once the session
 * lands so the page recovers without a manual reload.
 *
 * The signal fires outside act() on purpose: that is how the real
 * onIdTokenChanged callback delivers it, and act() hides the bug by flushing
 * React Router's intermediate "loading" render.
 */

vi.mock("~/lib/firebase.client", () => ({
  auth: {},
  ensureUser: vi.fn(),
  resetAuthBootstrap: vi.fn(),
}));

const { ErrorBoundary: KataErrorBoundary } = await import("~/routes/dojo.$beltSlug.$kataSlug");
const { ErrorBoundary: GymLeaderErrorBoundary } = await import("~/routes/dojo.$beltSlug.gym-leader");

afterEach(() => {
  resetSessionSyncState();
});

function renderLocked(ErrorBoundary: () => React.ReactElement) {
  let unlocked = false;
  const loader = vi.fn(() => {
    if (unlocked) return { ok: true };
    // eslint-disable-next-line no-restricted-syntax -- stands in for the loader's mapped 403 Response
    throw new Response("locked", { status: 403 });
  });
  const Stub = createRoutesStub([
    {
      Component: Unlocked,
      ErrorBoundary,
      loader,
      path: "/dojo/white/target",
    },
  ]);
  render(<Stub initialEntries={["/dojo/white/target?from=belt"]} />);
  return {
    loader,
    unlock: () => {
      unlocked = true;
    },
  };
}

function Unlocked() {
  const location = useLocation();
  return <div>Unlocked content at {location.pathname + location.search}</div>;
}

describe.each([
  ["kata", KataErrorBoundary],
  ["gym leader", GymLeaderErrorBoundary],
])("%s ErrorBoundary", (_name, ErrorBoundary) => {
  it("recovers from a pre-session 403 once the auth cookie lands", async () => {
    const { loader, unlock } = renderLocked(ErrorBoundary);
    await screen.findByText("Back to Dojo");
    expect(loader).toHaveBeenCalledTimes(1);

    unlock();
    notifySessionSynced("alice");

    await vi.waitFor(() => expect(loader).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("Unlocked content at /dojo/white/target?from=belt")).toBeTruthy();
    expect(screen.queryByText("Back to Dojo")).toBeNull();
  });

  it("re-runs the loader only once when the lock is genuine", async () => {
    const { loader } = renderLocked(ErrorBoundary);
    await screen.findByText("Back to Dojo");

    notifySessionSynced("alice");
    await vi.waitFor(() => expect(loader).toHaveBeenCalledTimes(2));

    // Give a runaway recovery loop time to show itself; the count must stay at two.
    await expect(
      vi.waitFor(() => expect(loader).toHaveBeenCalledTimes(3), { interval: 5, timeout: 100 }),
    ).rejects.toThrow();
    expect(loader).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Back to Dojo")).toBeTruthy();
  });
});
