import type { Meta, StoryObj } from "@storybook/react";
import { Card } from "./Card.js";

const meta: Meta<typeof Card> = {
  title: "ScenarioPlayer/Card",
  component: Card,
  tags: ["autodocs"],
  parameters: {
    layout: "centered",
  },
};
export default meta;
type Story = StoryObj<typeof Card>;

export const Default: Story = {
  args: { cardId: "sv08-001" },
};

export const Small: Story = {
  args: { cardId: "sv08-001", size: "sm" },
};

export const Large: Story = {
  args: { cardId: "sv08-001", size: "lg" },
};

export const ExtraLarge: Story = {
  args: { cardId: "sv08-001", size: "xl" as any },
};

export const FaceDown: Story = {
  args: { cardId: "sv08-001", faceDown: true },
};

export const Clickable: Story = {
  args: {
    cardId: "sv08-001",
    onClick: () => alert("Card clicked: sv08-001"),
  },
};

export const FaceDownSmall: Story = {
  args: { cardId: "sv08-001", faceDown: true, size: "sm" },
};

export const ErrorState: Story = {
  args: { cardId: "invalid-set-999" },
};
