import type { Meta, StoryObj } from "@storybook/react";

import { LogicNode } from "./LogicNode";

const meta: Meta<typeof LogicNode> = {
  component: LogicNode,
  parameters: {
    layout: "centered",
  },
  tags: ["autodocs"],
  title: "Molecules/LogicNode",
};

export default meta;
type Story = StoryObj<typeof LogicNode>;

export const Positive: Story = {
  args: {
    actions: [
      "Use 'Burning Darkness' for the KO",
      "Take final 2 prizes for the win",
    ],
    conditions: [
      "Remaining Prizes: 2",
      "Opponent's Active is a 2-prize Pokémon",
      "Charizard ex has 3 Fire Energy attached",
    ],
    metadata: [
      { label: "Complexity", value: "Low" },
      { label: "Win Prob.", value: "94%" },
    ],
    title: "Winning Prize Path",
    variant: "positive",
  },
};

export const Caution: Story = {
  args: {
    actions: [
      "Thin unnecessary resources from hand",
      "Prioritize benching a 'setup' Pokémon",
    ],
    conditions: [
      "Hand size > 6 cards",
      "Opponent has Iono in discard",
      "Remaining Prizes: 1 or 2",
    ],
    metadata: [
      { label: "Strategic Risk", value: "High" },
    ],
    title: "Iono Liability Check",
    variant: "caution",
  },
};

export const Info: Story = {
  args: {
    actions: [
      "Use Super Rod to shuffle Energy back",
      "Thin deck with Nest Ball before drawing",
    ],
    conditions: [
      "Super Rod in hand",
      "Discard pile contains > 2 Energy",
      "Deck size < 10 cards",
    ],
    metadata: [
      { label: "Layer", value: "Technical" },
      { label: "Source", value: "LA Reg. '26" },
    ],
    title: "Resource Management",
    variant: "info",
  },
};
