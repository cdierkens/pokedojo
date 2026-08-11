import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  NotificationArea,
  NotificationProvider,
  useNotify,
} from "./notify";

function Inner({ onMount }: { onMount?: (notify: ReturnType<typeof useNotify>) => void }) {
  const notify = useNotify();
  React.useEffect(() => {
    onMount?.(notify);
  }, [onMount, notify]);
  return (
    <button onClick={() => notify("Test notification", { type: "info" })}>
      Trigger
    </button>
  );
}

function TestHarness({ onMount }: { onMount?: (notify: ReturnType<typeof useNotify>) => void }) {
  return (
    <NotificationProvider>
      <NotificationArea />
      <Inner onMount={onMount} />
    </NotificationProvider>
  );
}

describe("NotificationProvider + useNotify", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders notifications when notify is called", async () => {
    render(<TestHarness />);

    await userEvent.click(screen.getByText("Trigger"));

    expect(screen.getByText("Test notification")).toBeInTheDocument();
  });

  it("renders success notifications with the message", async () => {
    let notifier: null | ReturnType<typeof useNotify> = null;

    render(
      <TestHarness
        onMount={(n) => {
          notifier = n;
        }}
      />
    );

    await act(async () => {
      notifier?.("Saved!", { type: "success" });
    });

    expect(screen.getByText("Saved!")).toBeInTheDocument();
  });

  it("renders error notifications with the message", async () => {
    let notifier: null | ReturnType<typeof useNotify> = null;

    render(
      <TestHarness
        onMount={(n) => {
          notifier = n;
        }}
      />
    );

    await act(async () => {
      notifier?.("Something went wrong", { type: "error" });
    });

    expect(screen.getByText("Something went wrong")).toBeInTheDocument();
  });

  it("auto-dismisses notifications after the default duration", async () => {
    vi.useFakeTimers();

    let notifier: null | ReturnType<typeof useNotify> = null;

    render(
      <TestHarness
        onMount={(n) => {
          notifier = n;
        }}
      />
    );

    act(() => {
      notifier?.("Auto-dismiss test");
    });

    expect(screen.getByText("Auto-dismiss test")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(3500);
    });

    expect(screen.queryByText("Auto-dismiss test")).not.toBeInTheDocument();
  });

  it("allows manual dismissal via close button", async () => {
    const user = userEvent.setup();

    let notifier: null | ReturnType<typeof useNotify> = null;

    render(
      <TestHarness
        onMount={(n) => {
          notifier = n;
        }}
      />
    );

    await act(async () => {
      notifier?.("Dismiss me");
    });

    expect(screen.getByText("Dismiss me")).toBeInTheDocument();

    const closeButton = screen.getByRole("button", { name: /dismiss/i });
    await user.click(closeButton);

    expect(screen.queryByText("Dismiss me")).not.toBeInTheDocument();
  });

  it("stacks multiple notifications", async () => {
    let notifier: null | ReturnType<typeof useNotify> = null;

    render(
      <TestHarness
        onMount={(n) => {
          notifier = n;
        }}
      />
    );

    await act(async () => {
      notifier?.("First");
      notifier?.("Second");
      notifier?.("Third");
    });

    expect(screen.getByText("First")).toBeInTheDocument();
    expect(screen.getByText("Second")).toBeInTheDocument();
    expect(screen.getByText("Third")).toBeInTheDocument();
  });

  it("has role=alert on each notification and aria-live on the container", async () => {
    let notifier: null | ReturnType<typeof useNotify> = null;

    render(
      <TestHarness
        onMount={(n) => {
          notifier = n;
        }}
      />
    );

    await act(async () => {
      notifier?.("Accessibility test");
    });

    const notification = screen.getByRole("alert");
    expect(notification).toHaveTextContent("Accessibility test");

    const container = screen.getByRole("region");
    expect(container).toHaveAttribute("aria-live", "polite");
  });
});
