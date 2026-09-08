import type { CardFace as CardFaceData } from "@pokedojo/logic";

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { CardPreview } from "../components/CardPreview";

const CHARIZARD: CardFaceData = {
  abilities: [{ effect: "Once during your turn, you may look at the top 2 cards of your deck.", name: "Infernal Reign", type: "Ability" }],
  attacks: [{ cost: ["Fire", "Fire"], damage: "180", effect: "Discard an Energy from this Pokémon.", name: "Burning Dark" }],
  effect: null,
  energyType: null,
  evolveFrom: "Charmeleon",
  hp: 330,
  image: "https://assets.tcgdex.net/en/sv/sv08/076/high.webp",
  localId: "076",
  name: "Charizard ex",
  rarity: "Double Rare",
  regulationMark: "H",
  resistances: [{ type: "Water", value: "-30" }],
  retreat: 2,
  setId: "sv08",
  setName: "Surging Sparks",
  stage: "Stage 2",
  subtypes: ["ex"],
  suffix: "ex",
  trainerType: null,
  types: ["Fire"],
  weaknesses: [{ type: "Lightning", value: "×2" }],
};

describe("CardPreview", () => {
  it("renders the full card text with a decorative image", () => {
    render(<CardPreview card={CHARIZARD} status="success" />);

    expect(screen.getByText("Charizard ex")).toBeInTheDocument();
    expect(screen.getByText("HP 330")).toBeInTheDocument();
    expect(screen.getByText("Infernal Reign")).toBeInTheDocument();
    expect(screen.getByText("Burning Dark")).toBeInTheDocument();
    expect(screen.getByAltText("")).toBeInTheDocument();
  });

  it("renders a skeleton while loading", () => {
    render(<CardPreview card={null} status="loading" />);

    expect(screen.getByTestId("card-preview-skeleton")).toBeInTheDocument();
  });

  it("renders an informative error without a retry button", () => {
    render(<CardPreview card={null} status="error" />);

    expect(screen.getByText(/Couldn't load this card/i)).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
