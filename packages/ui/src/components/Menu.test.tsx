import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { Menu, MenuItem } from "./Menu";

describe("Menu", () => {
  it("opens from its labelled trigger and runs the chosen action", async () => {
    const onCopy = vi.fn();
    render(
      <Menu label="Match actions">
        <MenuItem onAction={onCopy}>Copy Battle Log</MenuItem>
        <MenuItem tone="critical">Delete…</MenuItem>
      </Menu>,
    );
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Match actions" }));
    expect(screen.getByRole("menu")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("menuitem", { name: "Copy Battle Log" }));
    expect(onCopy).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("marks destructive items with the critical token", async () => {
    render(
      <Menu label="Match actions">
        <MenuItem tone="critical">Delete…</MenuItem>
      </Menu>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Match actions" }));
    expect(screen.getByRole("menuitem", { name: "Delete…" }).className).toMatch(/text-status-critical/);
  });
});
