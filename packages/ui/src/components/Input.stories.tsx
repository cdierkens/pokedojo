import type { Meta, StoryObj } from "@storybook/react";

import { Input } from "./Input";

const meta: Meta<typeof Input> = {
  component: Input,
  parameters: { layout: "centered" },
  tags: ["autodocs"],
  title: "Atoms/Input",
};

export default meta;
type Story = StoryObj<typeof Input>;

export const Default: Story = {
  args: { "aria-label": "Email", placeholder: "you@example.com" },
};

export const WithValue: Story = {
  args: { "aria-label": "Email", defaultValue: "chris@example.com" },
};

export const Disabled: Story = {
  args: { "aria-label": "Email", disabled: true, placeholder: "Disabled" },
};
