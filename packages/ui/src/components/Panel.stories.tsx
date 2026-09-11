import type { Meta, StoryObj } from "@storybook/react";

import { Panel } from "./Panel";

const meta: Meta<typeof Panel> = {
  component: Panel,
  parameters: {
    layout: "padded",
  },
  tags: ["autodocs"],
  title: "Atoms/Panel",
};

export default meta;
type Story = StoryObj<typeof Panel>;

export const Default: Story = {
  args: {
    children: "Panel content sits on a raised card-style surface.",
  },
};
