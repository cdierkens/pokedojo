import type { Meta, StoryObj } from "@storybook/react";
import { LogicNode } from "./LogicNode";

const meta: Meta<typeof LogicNode> = {
  title: "Molecules/LogicNode",
  component: LogicNode,
  parameters: {
    layout: "centered",
  },
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof LogicNode>;

export const Positive: Story = {
  args: {
    variant: "positive",
    title: "Winning Prize Path",
    conditions: [
      "Remaining Prizes: 2",
      "Opponent's Active is a 2-prize Pokémon",
      "Charizard ex has 3 Fire Energy attached",
    ],
    actions: [
      "Use 'Burning Darkness' for the KO",
      "Take final 2 prizes for the win",
    ],
    metadata: [
      { label: "Complexity", value: "Low" },
      { label: "Win Prob.", value: "94%" },
    ],
  },
};

export const Caution: Story = {
  args: {
    variant: "caution",
    title: "Iono Liability Check",
    conditions: [
      "Hand size > 6 cards",
      "Opponent has Iono in discard",
      "Remaining Prizes: 1 or 2",
    ],
    actions: [
      "Thin unnecessary resources from hand",
      "Prioritize benching a 'setup' Pokémon",
    ],
    metadata: [
      { label: "Strategic Risk", value: "High" },
    ],
  },
};

export const Info: Story = {
  args: {
    variant: "info",
    title: "Resource Management",
    conditions: [
      "Super Rod in hand",
      "Discard pile contains > 2 Energy",
      "Deck size < 10 cards",
    ],
    actions: [
      "Use Super Rod to shuffle Energy back",
      "Thin deck with Nest Ball before drawing",
    ],
    metadata: [
      { label: "Layer", value: "Technical" },
      { label: "Source", value: "LA Reg. '26" },
    ],
  },
};
