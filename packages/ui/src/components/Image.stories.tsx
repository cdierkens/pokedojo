import type { Meta, StoryObj } from "@storybook/react";

import { Image } from "./Image";

const meta: Meta<typeof Image> = {
  component: Image,
  parameters: { layout: "centered" },
  tags: ["autodocs"],
  title: "Atoms/Image",
};

export default meta;
type Story = StoryObj<typeof Image>;

export const CardImage: Story = {
  args: {
    alt: "Charizard ex",
    className: "h-56 w-40 rounded-lg border border-border",
    src: "https://assets.tcgdex.net/en/sv/sv08/076/high.webp",
  },
};

export const Decorative: Story = {
  args: { alt: "", className: "h-56 w-40", src: "https://assets.tcgdex.net/en/sv/sv08/076/high.webp" },
};