import type { Meta, StoryObj } from "@storybook/react";
import { DiscardViewer } from "./DiscardViewer.js";

const meta: Meta<typeof DiscardViewer> = {
  title: "ScenarioPlayer/DiscardViewer",
  component: DiscardViewer,
  tags: ["autodocs"],
  parameters: { layout: "fullscreen" },
};
export default meta;
type Story = StoryObj<typeof DiscardViewer>;

export const WithCards: Story = {
  args: {
    cardIds: ["sv08-001", "sv08-005", "sv08-007", "sv08-010", "sv08-015", "swsh3.5-62"],
    onClose: () => console.log("Closed"),
  },
};

export const Empty: Story = {
  args: {
    cardIds: [],
    onClose: () => console.log("Closed"),
  },
};
