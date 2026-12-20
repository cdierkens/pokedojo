import type { Meta, StoryObj } from "@storybook/react";

import { ButtonLink } from "./Button";

const meta: Meta<typeof ButtonLink> = {
  argTypes: {
    size: {
      control: "select",
      options: ["sm", "md", "lg"],
    },
    variant: {
      control: "select",
      options: ["brand", "positive", "caution", "critical", "info", "secondary", "ghost", "outline"],
    },
  },
  component: ButtonLink,
  parameters: {
    layout: "centered",
  },
  tags: ["autodocs"],
  title: "Atoms/ButtonLink",
};

export default meta;
type Story = StoryObj<typeof ButtonLink>;

export const Brand: Story = {
  args: {
    children: "Explore the Toolbelt",
    href: "/toolbelt",
    variant: "brand",
  },
};

export const Outline: Story = {
  args: {
    children: "Start with the Academy",
    href: "/academy",
    variant: "outline",
  },
};
