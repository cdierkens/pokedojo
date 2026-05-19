import type { Meta, StoryObj } from "@storybook/react";
import { Button } from "./Button";

const meta: Meta<typeof Button> = {
  title: "Atoms/Button",
  component: Button,
  parameters: {
    layout: "centered",
  },
  tags: ["autodocs"],
  argTypes: {
    variant: {
      control: "select",
      options: ["brand", "positive", "caution", "critical", "info", "secondary", "ghost"],
    },
    size: {
      control: "select",
      options: ["sm", "md", "lg"],
    },
  },
};

export default meta;
type Story = StoryObj<typeof Button>;

export const Brand: Story = {
  args: {
    children: "Brand Action",
    variant: "brand",
  },
};

export const Positive: Story = {
  args: {
    children: "Success Path",
    variant: "positive",
  },
};

export const Caution: Story = {
  args: {
    children: "Warning State",
    variant: "caution",
  },
};

export const Critical: Story = {
  args: {
    children: "Error / Loss",
    variant: "critical",
  },
};

export const Info: Story = {
  args: {
    children: "Supplement",
    variant: "info",
  },
};

export const Secondary: Story = {
  args: {
    children: "Neutral Action",
    variant: "secondary",
  },
};
