import type { Meta, StoryObj } from "@storybook/react";
import { CardZone } from "./CardZone.js";

const meta: Meta<typeof CardZone> = {
  title: "ScenarioPlayer/CardZone",
  component: CardZone,
  tags: ["autodocs"],
  parameters: { layout: "centered" },
};
export default meta;
type Story = StoryObj<typeof CardZone>;

export const WithCards: Story = {
  args: {
    label: "Hand",
    cardIds: ["sv08-001", "sv08-005", "sv08-007"],
  },
};

export const Empty: Story = {
  args: { label: "Bench", cardIds: [] },
};

export const WithDeckCount: Story = {
  args: { label: "Deck", cardIds: [], count: 47 },
};

export const ClickableDiscard: Story = {
  args: {
    label: "Discard",
    cardIds: ["sv08-010", "sv08-015"],
    clickable: true,
    onClick: () => alert("Inspect discard"),
  },
};

export const FaceDown: Story = {
  args: {
    label: "Opponent Hand",
    cardIds: ["sv08-001", "sv08-005", "sv08-007", "sv08-010", "sv08-015", "swsh3.5-62"],
    faceDown: true,
  },
};
