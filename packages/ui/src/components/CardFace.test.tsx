import type { CardFace as CardFaceData } from "@pokedojo/logic";

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { CardFace } from "./CardFace";

const card: CardFaceData = {
  abilities: [],
  attacks: [],
  effect: "Heal 30 damage from 1 of your Pokémon.",
  energyType: null,
  evolveFrom: null,
  hp: null,
  image: "https://example.com/potion.jpg",
  localId: "33",
  name: "Potion",
  rarity: null,
  regulationMark: "H",
  resistances: [],
  retreat: null,
  setId: "mfb",
  setName: "My First Battle",
  stage: null,
  subtypes: [],
  suffix: null,
  trainerType: "Item",
  types: [],
  weaknesses: [],
};

describe("CardFace", () => {
  it("renders a plain thumbnail by default", () => {
    render(<CardFace card={card} />);
    expect(screen.queryByRole("button", { name: "Zoom Potion" })).not.toBeInTheDocument();
  });

  it("wraps the thumbnail in a focusable zoom trigger when zoomOnHover is set", () => {
    render(<CardFace card={card} zoomOnHover />);
    expect(screen.getByRole("button", { name: "Zoom Potion" })).toHaveAttribute("tabindex", "0");
  });

  it("shows the full card preview on hover", async () => {
    const user = userEvent.setup();
    render(<CardFace card={card} zoomOnHover />);

    const trigger = screen.getByRole("button", { name: "Zoom Potion" });
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

    // Pointer move onto body first establishes pointer modality for RAC's useHover.
    await user.pointer([{ target: document.body }, { target: trigger }]);
    const tooltip = await screen.findByRole("tooltip");
    expect(tooltip).toBeInTheDocument();
    expect(tooltip.querySelector("img")).toHaveAttribute("src", card.image);
  });

  it("shows the full card preview on keyboard focus", async () => {
    const user = userEvent.setup();
    render(<CardFace card={card} zoomOnHover />);

    await user.tab();
    expect(await screen.findByRole("tooltip")).toBeInTheDocument();
  });
});
