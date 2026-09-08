import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { HoverCard } from "../components/HoverCard";

function renderHoverCard() {
  render(
    <HoverCard closeDelay={0} delay={0}>
      <HoverCard.Trigger>
        <button type="button">Trigger</button>
      </HoverCard.Trigger>
      <HoverCard.Content>Card preview content</HoverCard.Content>
    </HoverCard>,
  );
}

describe("HoverCard", () => {
  it("opens on hover and closes on mouse leave", async () => {
    const user = userEvent.setup();
    renderHoverCard();

    const trigger = screen.getByRole("button", { name: "Trigger" });
    expect(screen.queryByText("Card preview content")).not.toBeInTheDocument();

    // A preceding pointer move onto document.body establishes pointer modality;
    // user.hover() alone jumps straight to the trigger and never registers as
    // pointer modality, so onHoverStart would ignore it in jsdom.
    await user.pointer([{ target: document.body }, { target: trigger }]);
    expect(await screen.findByText("Card preview content")).toBeInTheDocument();

    await user.pointer({ target: document.body });
    expect(screen.queryByText("Card preview content")).not.toBeInTheDocument();
  });

  it("opens on keyboard focus", async () => {
    const user = userEvent.setup();
    renderHoverCard();

    // Tab establishes keyboard modality and focuses the trigger, which RAC's
    // onFocus requires (isFocusVisible) to open the tooltip.
    expect(screen.queryByText("Card preview content")).not.toBeInTheDocument();
    await user.tab();
    expect(await screen.findByText("Card preview content")).toBeInTheDocument();
  });

  it("closes on Escape", async () => {
    const user = userEvent.setup();
    renderHoverCard();

    await user.tab();
    expect(await screen.findByText("Card preview content")).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(screen.queryByText("Card preview content")).not.toBeInTheDocument();
  });
});
