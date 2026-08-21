import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Input } from "../components/Input";
import { Select } from "../components/Select";
import { Textarea } from "../components/Textarea";

describe("Input", () => {
  it("renders a textbox with the full control contract", () => {
    render(<Input aria-label="Email" placeholder="you@example.com" />);

    const input = screen.getByRole("textbox", { name: "Email" });
    expect(input).toBeInTheDocument();
    expect(input).toHaveAttribute("placeholder", "you@example.com");
    expect(input.className).toMatch(/text-content-primary/);
    expect(input.className).toMatch(/bg-surface-raised/);
    expect(input.className).toMatch(/placeholder:text-content-subtle/);
  });

  it("applies the disabled styles when disabled", () => {
    render(<Input aria-label="Email" disabled />);

    expect(screen.getByRole("textbox")).toBeDisabled();
  });
});

describe("Textarea", () => {
  it("renders a textbox element", () => {
    render(<Textarea aria-label="Notes" placeholder="Paste decklist" />);

    const textarea = screen.getByRole("textbox", { name: "Notes" });
    expect(textarea.tagName).toBe("TEXTAREA");
    expect(textarea.className).toMatch(/text-content-primary/);
    expect(textarea.className).toMatch(/bg-surface-raised/);
  });
});

describe("Select", () => {
  it("renders a combobox with options", () => {
    render(
      <Select aria-label="Archetype">
        <option value="a">A</option>
        <option value="b">B</option>
      </Select>
    );

    const select = screen.getByRole("combobox", { name: "Archetype" });
    expect(select).toBeInTheDocument();
    expect(screen.getAllByRole("option")).toHaveLength(2);
  });
});
