import type { Meta, StoryObj } from "@storybook/react";

import { Select } from "./Select";

const meta: Meta<typeof Select> = {
  component: Select,
  parameters: { layout: "centered" },
  tags: ["autodocs"],
  title: "Atoms/Select",
};

export default meta;
type Story = StoryObj<typeof Select>;

export const Default: Story = {
  args: {
    "aria-label": "Archetype",
    children: (
      <>
        <option value="gardevoir">Gardevoir ex</option>
        <option value="charizard">Charizard ex</option>
        <option value="miraidon">Miraidon ex</option>
      </>
    ),
  },
};
