import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ToggleChipGroup } from "./ToggleChipGroup";

const options = [
  { label: "Fire", value: "fire" },
  { label: "Water", value: "water" },
];

describe("ToggleChipGroup", () => {
  it("marks selected chips pressed and toggles on click", async () => {
    const onChange = vi.fn();
    render(
      <ToggleChipGroup
        aria-label="Type"
        onChange={onChange}
        options={options}
        value={new Set(["fire"])}
      />,
    );

    expect(screen.getByRole("button", { name: "Fire" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Water" })).toHaveAttribute("aria-pressed", "false");

    await userEvent.click(screen.getByRole("button", { name: "Water" }));

    expect(onChange).toHaveBeenCalledTimes(1);
    expect([...onChange.mock.calls[0][0]].sort()).toEqual(["fire", "water"]);
  });

  it("uses semantic text tokens on every chip", () => {
    render(<ToggleChipGroup aria-label="Type" onChange={vi.fn()} options={options} value={new Set()} />);
    expect(screen.getByRole("button", { name: "Fire" }).className).toMatch(/text-content-primary/);
  });
});
