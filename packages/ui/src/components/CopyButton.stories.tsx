import type { Meta, StoryObj } from "@storybook/react";

import { CopyButton } from "./CopyButton";

const meta: Meta<typeof CopyButton> = {
  argTypes: {
    size: {
      control: "select",
      options: ["sm", "md"],
    },
    variant: {
      control: "select",
      options: ["brand", "positive", "caution", "critical", "info", "secondary", "ghost", "outline"],
    },
  },
  component: CopyButton,
  parameters: {
    layout: "centered",
  },
  tags: ["autodocs"],
  title: "Atoms/CopyButton",
};

export default meta;
type Story = StoryObj<typeof CopyButton>;

export const Idle: Story = {
  args: {
    value: "pnpm ops status",
  },
};

export const CustomLabel: Story = {
  args: {
    label: "Copy query",
    value: "item lock",
  },
};

export const WithFailedLabel: Story = {
  args: {
    failedLabel: "Copy failed",
    value: "pdj_example-token",
  },
};

export const Large: Story = {
  args: {
    size: "md",
    value: "pnpm ops meta archetype dragapult",
  },
};

export const Positive: Story = {
  args: {
    value: "Pokémon: 60",
    variant: "positive",
  },
};