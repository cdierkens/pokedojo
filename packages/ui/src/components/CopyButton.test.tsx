import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { CopyButton } from "./CopyButton";

describe("CopyButton", () => {
  beforeEach(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
    });
  });

  it("copies the value and shows feedback", async () => {
    render(<CopyButton value="pnpm ops status" />);
    const writeText = vi.mocked(navigator.clipboard.writeText);

    await userEvent.click(screen.getByRole("button", { name: "Copy" }));

    expect(writeText).toHaveBeenCalledWith("pnpm ops status");
    expect(screen.getByRole("button", { name: "Copied" })).toBeInTheDocument();
    expect(screen.getByText("Copied")).toHaveAttribute("aria-live", "polite");
  });

  it("keeps the idle state when the clipboard is unavailable", async () => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) },
    });
    render(<CopyButton value="x" />);

    await userEvent.click(screen.getByRole("button", { name: "Copy" }));

    expect(screen.getByRole("button", { name: "Copy" })).toBeInTheDocument();
  });

  it("no-ops without throwing when the Clipboard API is absent", async () => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
    render(<CopyButton value="x" />);

    await userEvent.click(screen.getByRole("button", { name: "Copy" }));

    expect(screen.getByRole("button", { name: "Copy" })).toBeInTheDocument();
  });

  it("shows a pending state while the write is in flight and is disabled", async () => {
    const deferred = Promise.withResolvers<void>();
    const writeText = vi.fn().mockReturnValue(deferred.promise);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    render(<CopyButton value="x" />);

    await userEvent.click(screen.getByRole("button", { name: "Copy" }));

    const pending = screen.getByRole("button", { name: "Copy" });
    expect(pending).toBeDisabled();

    deferred.resolve();
    await screen.findByRole("button", { name: "Copied" });
    expect(screen.getByRole("button", { name: "Copied" })).not.toBeDisabled();
  });

  it("shows failedLabel when the write is rejected", async () => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) },
    });
    render(<CopyButton failedLabel="Copy failed" value="x" />);

    await userEvent.click(screen.getByRole("button", { name: "Copy" }));

    expect(await screen.findByRole("button", { name: "Copy failed" })).toBeInTheDocument();
  });

  it("shows failedLabel when the Clipboard API is absent", async () => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
    render(<CopyButton failedLabel="Copy failed" value="x" />);

    await userEvent.click(screen.getByRole("button", { name: "Copy" }));

    expect(screen.getByRole("button", { name: "Copy failed" })).toBeInTheDocument();
  });
});