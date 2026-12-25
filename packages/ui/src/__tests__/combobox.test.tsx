import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import type { ComboboxOption } from "../components/Combobox";

import { Combobox } from "../components/Combobox";

const OPTIONS: readonly ComboboxOption[] = [
  { id: "ultra-ball", label: "Ultra Ball" },
  { id: "ultra-ball-ex", label: "Ultra Ball ex" },
];

interface HarnessProps {
  readonly emptyMessage?: string;
  readonly initial?: string;
  readonly isDisabled?: boolean;
  readonly isLoading?: boolean;
  readonly onSelect?: (option: ComboboxOption) => void;
  readonly onSubmit?: () => void;
  readonly options?: readonly ComboboxOption[];
}

function Harness({ emptyMessage, initial = "", isDisabled, isLoading, onSelect = vi.fn(), onSubmit, options = OPTIONS }: HarnessProps) {
  const [value, setValue] = useState(initial);
  return (
    <Combobox
      aria-label="Card name"
      emptyMessage={emptyMessage}
      isDisabled={isDisabled}
      isLoading={isLoading}
      onInputChange={setValue}
      onSelect={(option) => {
        onSelect(option);
        setValue(option.label);
      }}
      onSubmit={onSubmit}
      options={options}
      placeholder="Type a card name"
      value={value}
    />
  );
}

describe("Combobox", () => {
  it("renders the full control contract and options through keyboard navigation", async () => {
    const onSelect = vi.fn();
    const user = userEvent.setup();
    render(<Harness onSelect={onSelect} />);
    const input = screen.getByRole("combobox", { name: "Card name" });
    expect(input).toHaveAttribute("placeholder", "Type a card name");
    expect(input.className).toMatch(/bg-surface-raised/);
    expect(input.className).toMatch(/text-content-primary/);
    expect(input.className).toMatch(/placeholder:text-content-subtle/);
    expect(input.className).toMatch(/border-input/);
    expect(input.className).toMatch(/focus-visible:ring-2/);
    expect(input.className).toMatch(/disabled:opacity-50/);

    await user.type(input, "ultra");
    expect(await screen.findByRole("option", { name: "Ultra Ball" })).toBeInTheDocument();
    await user.keyboard("{ArrowDown}{Enter}");
    expect(onSelect).toHaveBeenCalledWith(OPTIONS[0]);
    await waitFor(() => expect(input).toHaveValue("Ultra Ball"));
  });

  it("calls onSubmit on Enter with suggestions open and no active option", async () => {
    const onSelect = vi.fn();
    const onSubmit = vi.fn();
    const user = userEvent.setup();
    render(<Harness onSelect={onSelect} onSubmit={onSubmit} />);
    const input = screen.getByRole("combobox", { name: "Card name" });
    await user.type(input, "ultra");
    expect(await screen.findByRole("option", { name: "Ultra Ball" })).toBeInTheDocument();
    await user.keyboard("{Enter}");
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("moves highlight with ArrowDown/ArrowUp and selects the highlighted option without submitting", async () => {
    const onSelect = vi.fn();
    const onSubmit = vi.fn();
    const user = userEvent.setup();
    render(<Harness onSelect={onSelect} onSubmit={onSubmit} />);
    const input = screen.getByRole("combobox", { name: "Card name" });
    await user.type(input, "ultra");
    const first = await screen.findByRole("option", { name: "Ultra Ball" });
    const second = await screen.findByRole("option", { name: "Ultra Ball ex" });
    await user.keyboard("{ArrowDown}{ArrowDown}");
    expect(second).toHaveAttribute("data-focused", "true");
    await user.keyboard("{ArrowUp}");
    expect(first).toHaveAttribute("data-focused", "true");
    await user.keyboard("{Enter}");
    expect(onSelect).toHaveBeenCalledWith(OPTIONS[0]);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("passes through normalized punctuation-folded options and selects all three", async () => {
    const onSelect = vi.fn();
    const user = userEvent.setup();
    render(
      <Harness
        onSelect={onSelect}
        options={[
          { id: "prof", label: "Professor's Research" },
          { id: "far", label: "Farfetch'd" },
          { id: "ultra", label: "Ultra Ball" },
        ]}
      />,
    );
    const input = screen.getByRole("combobox", { name: "Card name" });
    await user.type(input, "professors research");
    expect(await screen.findByRole("option", { name: "Professor's Research" })).toBeInTheDocument();
    await user.keyboard("{ArrowDown}{Enter}");
    expect(onSelect).toHaveBeenLastCalledWith({ id: "prof", label: "Professor's Research" });

    await user.clear(input);
    await user.type(input, "farfetchd");
    const farfetchd = await screen.findByRole("option", { name: "Farfetch'd" });
    await user.click(farfetchd);
    expect(onSelect).toHaveBeenLastCalledWith({ id: "far", label: "Farfetch'd" });

    await user.clear(input);
    await user.type(input, "ultra-ball");
    const ultraBall = await screen.findByRole("option", { name: "Ultra Ball" });
    await user.click(ultraBall);
    expect(onSelect).toHaveBeenLastCalledWith({ id: "ultra", label: "Ultra Ball" });
  });

  it("does not submit on a composing Enter", async () => {
    const onSelect = vi.fn();
    const onSubmit = vi.fn();
    const user = userEvent.setup();
    render(<Harness onSelect={onSelect} onSubmit={onSubmit} />);
    const input = screen.getByRole("combobox", { name: "Card name" });
    await user.type(input, "ultra");
    expect(await screen.findByRole("option", { name: "Ultra Ball" })).toBeInTheDocument();
    fireEvent(input, new KeyboardEvent("keydown", {
      bubbles: true,
      cancelable: true,
      isComposing: true,
      key: "Enter",
    }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(onSelect).not.toHaveBeenCalled();
    await user.keyboard("{Enter}");
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("closes on Escape without selecting", async () => {
    const onSelect = vi.fn();
    const user = userEvent.setup();
    render(<Harness onSelect={onSelect} />);
    const input = screen.getByRole("combobox", { name: "Card name" });
    await user.type(input, "ultra");
    expect(await screen.findByRole("option", { name: "Ultra Ball" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("option")).not.toBeInTheDocument());
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("does not select when no option matches", async () => {
    const onSelect = vi.fn();
    const user = userEvent.setup();
    render(<Harness onSelect={onSelect} options={[]} />);
    const input = screen.getByRole("combobox", { name: "Card name" });
    await user.type(input, "zzz");
    await user.keyboard("{ArrowDown}{Enter}");
    expect(onSelect).not.toHaveBeenCalled();
    expect(input).toHaveValue("zzz");
  });

  it("supports disabled, loading, and empty message states", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Harness isDisabled />);
    expect(screen.getByRole("combobox", { name: "Card name" })).toBeDisabled();

    rerender(<Harness isLoading options={[]} />);
    const input = screen.getByRole("combobox", { name: "Card name" });
    await user.type(input, "u");
    expect(await screen.findByText("Loading suggestions…")).toBeInTheDocument();
    expect(document.querySelector("svg.animate-spin")).not.toBeNull();

    rerender(<Harness emptyMessage="No matching card names" options={[]} />);
    expect(await screen.findByText("No matching card names")).toBeInTheDocument();
  });
});
