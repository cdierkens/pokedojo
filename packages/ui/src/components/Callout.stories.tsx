import type { Meta, StoryObj } from "@storybook/react";

import { Callout } from "./Callout";

const meta: Meta<typeof Callout> = {
  component: Callout,
  parameters: {
    layout: "padded",
  },
  tags: ["autodocs"],
  title: "Atoms/Callout",
};

export default meta;
type Story = StoryObj<typeof Callout>;

export const Info: Story = {
  args: {
    children: "Always count your prize cards during your first deck search to identify missing resources.",
    title: "Strategic Tip",
    variant: "info",
  },
};

export const Positive: Story = {
  args: {
    children: "Playing Arven here guarantees you both the Tool and Item needed to secure the KO.",
    title: "Optimal Play",
    variant: "positive",
  },
};

export const Caution: Story = {
  args: {
    children: "Benchmarking this Pokémon creates a 2-prize liability if your opponent has a Boss's Orders.",
    title: "Risk Detected",
    variant: "caution",
  },
};

export const Critical: Story = {
  args: {
    children: "Attacking this turn leaves you without enough energy to respond to their next threat.",
    title: "Losing Line",
    variant: "critical",
  },
};
