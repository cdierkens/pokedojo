import type { Meta, StoryObj } from "@storybook/react";

import { Textarea } from "./Textarea";

const meta: Meta<typeof Textarea> = {
  component: Textarea,
  parameters: { layout: "centered" },
  tags: ["autodocs"],
  title: "Atoms/Textarea",
};

export default meta;
type Story = StoryObj<typeof Textarea>;

export const Default: Story = {
  args: { "aria-label": "Decklist", placeholder: "Paste decklist here…" },
};

export const Disabled: Story = {
  args: { "aria-label": "Decklist", disabled: true, placeholder: "Disabled" },
};
