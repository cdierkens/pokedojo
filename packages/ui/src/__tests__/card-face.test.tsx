import type { CardFace as CardFaceData } from "@pokedojo/logic";

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { CardFace } from "../components/CardFace";

const CHARIZARD: CardFaceData = {
  abilities: [{ effect: "Once during your turn, you may look at the top 2 cards of your deck.", name: "Infernal Reign", type: "Ability" }],
  attacks: [{ cost: ["Fire", "Fire"], damage: "180", effect: "Discard an Energy from this Pokémon.", name: "Burning Dark" }],
  effect: null,
  energyType: null,
  evolveFrom: "Charmeleon",
  hp: 330,
  image: "https://assets.tcgdex.net/en/sv/sv08/076",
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

const TRAINER: CardFaceData = {
  abilities: null,
  attacks: null,
  effect: "Search your deck for up to 2 Basic Pokémon, reveal them, and put them into your hand. Then, shuffle your deck.",
  energyType: null,
  evolveFrom: null,
  hp: null,
  image: null,
  localId: "146",
  name: "Brock's Scouting",
  rarity: "Uncommon",
  regulationMark: "I",
  resistances: null,
  retreat: null,
  setId: "sv09",
  setName: "Journey Together",
  stage: null,
  subtypes: null,
  suffix: null,
  trainerType: "Supporter",
  types: null,
  weaknesses: null,
};

describe("CardFace", () => {
  it("renders the scanned image with the card name as alt text", () => {
    render(<CardFace card={CHARIZARD} />);

    const img = screen.getByAltText("Charizard ex");
    expect(img).toHaveAttribute("src", "https://assets.tcgdex.net/en/sv/sv08/076");
  });

  it("renders a placeholder when there is no scanned image", () => {
    render(<CardFace card={TRAINER} />);

    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByTestId("card-face-placeholder")).toBeInTheDocument();
  });

  it("renders name, hp, types, stage, and rule-box suffix", () => {
    render(<CardFace card={CHARIZARD} />);

    expect(screen.getByText("Charizard ex")).toBeInTheDocument();
    expect(screen.getByText("HP 330")).toBeInTheDocument();
    expect(screen.getAllByText("Fire").length).toBeGreaterThan(0);
    expect(screen.getByText("Stage 2")).toBeInTheDocument();
    expect(screen.getByText("ex")).toBeInTheDocument();
  });

  it("renders ability and attack text", () => {
    render(<CardFace card={CHARIZARD} />);

    expect(screen.getByText("Infernal Reign")).toBeInTheDocument();
    expect(screen.getByText(/Once during your turn/)).toBeInTheDocument();
    expect(screen.getByText("Burning Dark")).toBeInTheDocument();
    expect(screen.getByText("180")).toBeInTheDocument();
    expect(screen.getByText(/Discard an Energy/)).toBeInTheDocument();
  });

  it("renders weakness, resistance, and retreat cost", () => {
    render(<CardFace card={CHARIZARD} />);

    expect(screen.getByText(/Lightning/)).toBeInTheDocument();
    expect(screen.getByText(/×2/)).toBeInTheDocument();
    expect(screen.getByText(/Water/)).toBeInTheDocument();
    expect(screen.getByText(/-30/)).toBeInTheDocument();
    expect(screen.getByText(/Retreat 2/)).toBeInTheDocument();
  });

  it("renders set, collector number, rarity, and regulation mark", () => {
    render(<CardFace card={CHARIZARD} />);

    expect(screen.getByText(/Surging Sparks/)).toBeInTheDocument();
    expect(screen.getByText(/076/)).toBeInTheDocument();
    expect(screen.getByText(/Double Rare/)).toBeInTheDocument();
    expect(screen.getByText(/· H$/)).toBeInTheDocument();
  });

  it("renders trainer effect and trainer type", () => {
    render(<CardFace card={TRAINER} />);

    expect(screen.getByText(/Search your deck/)).toBeInTheDocument();
    expect(screen.getByText("Supporter")).toBeInTheDocument();
  });
});
