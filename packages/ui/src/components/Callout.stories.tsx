import type { Meta, StoryObj } from "@storybook/react";
import { Callout } from "./Callout";

const meta: Meta<typeof Callout> = {
  title: "Atoms/Callout",
  component: Callout,
  parameters: {
    layout: "padded",
  },
  tags: ["autodocs"],
};

export default meta;
type Story = StoryObj<typeof Callout>;

export const Info: Story = {
  args: {
    variant: "info",
    title: "Strategic Tip",
    children: "Always count your prize cards during your first deck search to identify missing resources.",
  },
};

export const Positive: Story = {
  args: {
    variant: "positive",
    title: "Optimal Play",
    children: "Playing Arven here guarantees you both the Tool and Item needed to secure the KO.",
  },
};

export const Caution: Story = {
  args: {
    variant: "caution",
    title: "Risk Detected",
    children: "Benchmarking this Pokémon creates a 2-prize liability if your opponent has a Boss's Orders.",
  },
};

export const Critical: Story = {
  args: {
    variant: "critical",
    title: "Losing Line",
    children: "Attacking this turn leaves you without enough energy to respond to their next threat.",
  },
};
