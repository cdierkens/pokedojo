import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Checkbox } from "./Checkbox";

const marks = (label: string) => {
  const root = screen.getByText(label).closest("label");
  return {
    check: root?.querySelector("svg.lucide-check"),
    dash: root?.querySelector("svg.lucide-minus"),
    root,
  };
};

describe("Checkbox", () => {
  it("shows a dash, not a check, while indeterminate", () => {
    render(<Checkbox isIndeterminate>Select all</Checkbox>);
    const { check, dash, root } = marks("Select all");
    expect(screen.getByRole("checkbox", { name: "Select all" })).toBePartiallyChecked();
    expect(root).toHaveAttribute("data-indeterminate");
    expect(dash).toHaveClass("group-data-[indeterminate]:opacity-100");
    expect(check).toHaveClass("group-data-[indeterminate]:!opacity-0");
  });

  it("fills the box when indeterminate, like when selected", () => {
    render(<Checkbox isIndeterminate>Select all</Checkbox>);
    const box = marks("Select all").dash?.parentElement;
    expect(box).toHaveClass("group-data-[indeterminate]:bg-brand", "group-data-[indeterminate]:border-brand");
  });

  it("shows only the check when selected", () => {
    render(<Checkbox defaultSelected>Opted in</Checkbox>);
    const { check, dash } = marks("Opted in");
    expect(check).toHaveClass("opacity-0", "group-data-[selected]:opacity-100");
    expect(dash).toHaveClass("opacity-0");
    expect(dash).not.toHaveClass("group-data-[selected]:opacity-100");
  });
});
