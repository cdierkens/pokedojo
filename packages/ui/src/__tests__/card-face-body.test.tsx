import type { CardFace as CardFaceData } from "@pokedojo/logic";

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { CardFaceBody } from "../components/CardFaceBody";

const CHARIZARD: CardFaceData = {
  abilities: [{ effect: "Once during your turn, you may look at the top 2 cards of your deck.", name: "Infernal Reign", type: "Ability" }],
  attacks: [{ cost: ["Fire", "Fire"], damage: "180", effect: "Discard an Energy from this Pokémon.", name: "Burning Dark" }],
  effect: null,
  energyType: null,
  evolveFrom: "Charmeleon",
  hp: 330,
  image: null,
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

describe("CardFaceBody", () => {
  it("renders the full card text without an image", () => {
    render(<CardFaceBody card={CHARIZARD} />);

    expect(screen.getByText("Charizard ex")).toBeInTheDocument();
    expect(screen.getByText("HP 330")).toBeInTheDocument();
    expect(screen.getByText("Infernal Reign")).toBeInTheDocument();
    expect(screen.getByText("Burning Dark")).toBeInTheDocument();
    expect(screen.getByText(/Retreat 2/)).toBeInTheDocument();
    expect(screen.getByText(/Surging Sparks/)).toBeInTheDocument();
    expect(screen.queryByRole("img")).toBeNull();
  });
});
