import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { Checkbox } from "../components/Checkbox";
import { Switch } from "../components/Switch";

describe("Checkbox", () => {
  it("renders a checkbox and toggles on click", async () => {
    const user = userEvent.setup();
    render(<Checkbox>Remember me</Checkbox>);

    const checkbox = screen.getByRole("checkbox", { name: "Remember me" });
    expect(checkbox).not.toBeChecked();

    await user.click(checkbox);
    expect(checkbox).toBeChecked();
  });
});

describe("Switch", () => {
  it("renders a switch and toggles on click", async () => {
    const user = userEvent.setup();
    render(<Switch aria-label="Dark mode" />);

    const switchEl = screen.getByRole("switch", { name: "Dark mode" });
    expect(switchEl).not.toBeChecked();

    await user.click(switchEl);
    expect(switchEl).toBeChecked();
  });
});
