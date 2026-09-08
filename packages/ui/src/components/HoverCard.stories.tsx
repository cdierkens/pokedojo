import type { Meta, StoryObj } from "@storybook/react";

import { HoverCard } from "./HoverCard";

const meta: Meta<typeof HoverCard> = {
  component: HoverCard,
  parameters: { layout: "centered" },
  tags: ["autodocs"],
  title: "Molecules/HoverCard",
};

export default meta;
type Story = StoryObj<typeof HoverCard>;

export const Default: Story = {
  render: () => (
    <HoverCard>
      <HoverCard.Trigger>
        <button
          className="rounded-md border border-border bg-surface-raised px-3 py-1.5 text-sm text-content-primary"
          type="button"
        >
          Hover me
        </button>
      </HoverCard.Trigger>
      <HoverCard.Content>
        <p className="text-sm text-content-secondary">A compact preview appears here.</p>
      </HoverCard.Content>
    </HoverCard>
  ),
};
