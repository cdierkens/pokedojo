import type { Meta, StoryObj } from "@storybook/react";

import { Button } from "./Button";
import { EmptyState } from "./EmptyState";
import { Skeleton } from "./Skeleton";

export default {
  component: Skeleton,
  parameters: { layout: "centered" },
  tags: ["autodocs"],
  title: "Atoms/Feedback",
} satisfies Meta<typeof Skeleton>;

type Story = StoryObj<typeof Skeleton>;

export const SkeletonLine: Story = {
  render: () => <Skeleton className="h-4 w-64" />,
};

export const SkeletonCard: Story = {
  render: () => <Skeleton className="h-32 w-64" />,
};

export const EmptyStateDefault: Story = {
  render: () => (
    <EmptyState
      action={<Button variant="secondary">Reset filters</Button>}
      description="Try a different search term."
      title="No matches"
    />
  ),
};
