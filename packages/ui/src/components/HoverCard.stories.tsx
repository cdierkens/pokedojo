import type { Meta, StoryObj } from "@storybook/react";

import { Button } from "./Button";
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
        <Button size="sm" type="button" variant="outline">Hover me</Button>
      </HoverCard.Trigger>
      <HoverCard.Content>
        <p className="text-sm text-content-secondary">A compact preview appears here.</p>
      </HoverCard.Content>
    </HoverCard>
  ),
};

export const WideContent: Story = {
  render: () => (
    <HoverCard>
      <HoverCard.Trigger>
        <Button size="sm" type="button" variant="outline">Hover for wide content</Button>
      </HoverCard.Trigger>
      <HoverCard.Content maxWidthClassName="max-w-none">
        <div className="aspect-[5/7] w-[min(300px,57vh,calc(100vw-2rem))] rounded-xl border border-border bg-surface-sunken" />
      </HoverCard.Content>
    </HoverCard>
  ),
};
