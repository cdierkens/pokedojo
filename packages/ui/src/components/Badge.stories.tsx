import type { Meta, StoryObj } from "@storybook/react";

import { Badge } from "./Badge";

const meta: Meta<typeof Badge> = {
  argTypes: {
    variant: {
      control: "select",
      options: ["brand", "positive", "caution", "critical", "info", "secondary", "outline"],
    },
  },
  component: Badge,
  parameters: { layout: "centered" },
  tags: ["autodocs"],
  title: "Atoms/Badge",
};

export default meta;
type Story = StoryObj<typeof Badge>;

export const Brand: Story = { args: { children: "Trainer", variant: "brand" } };
export const Positive: Story = { args: { children: "Win", variant: "positive" } };
export const Caution: Story = { args: { children: "In review", variant: "caution" } };
export const Critical: Story = { args: { children: "Loss", variant: "critical" } };
export const Info: Story = { args: { children: "New", variant: "info" } };
export const Secondary: Story = { args: { children: "Tag", variant: "secondary" } };
export const Outline: Story = { args: { children: "Draft", variant: "outline" } };
