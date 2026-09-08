import type { CardFace as CardFaceData } from "@pokedojo/logic";
import type { Meta, StoryObj } from "@storybook/react";

import { CardPreview } from "./CardPreview";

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

const meta: Meta<typeof CardPreview> = {
  component: CardPreview,
  parameters: { layout: "centered" },
  tags: ["autodocs"],
  title: "Molecules/CardPreview",
};

export default meta;
type Story = StoryObj<typeof CardPreview>;

export const Resolved: Story = { args: { card: CHARIZARD, status: "success" } };
export const Loading: Story = { args: { card: null, status: "loading" } };
export const Error: Story = { args: { card: null, status: "error" } };