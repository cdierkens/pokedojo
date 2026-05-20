import type { Meta, StoryObj } from "@storybook/react";
import { CardDetail } from "./CardDetail.js";

const meta: Meta<typeof CardDetail> = {
  title: "ScenarioPlayer/CardDetail",
  component: CardDetail,
  tags: ["autodocs"],
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj<typeof CardDetail>;

export const PokemonCard: Story = {
  args: {
    cardId: "sv08-001",
    onClose: () => console.log("Closed"),
  },
};

export const TrainerCard: Story = {
  args: {
    cardId: "sv04.5-091",
    onClose: () => console.log("Closed"),
  },
};
