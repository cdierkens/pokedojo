import type { Meta, StoryObj } from "@storybook/react";

import { FilterChip } from "./FilterChip";
import { ResultCount } from "./ResultCount";

const meta: Meta<typeof FilterChip> = {
  component: FilterChip,
  parameters: { layout: "padded" },
  tags: ["autodocs"],
  title: "Atoms/FilterChip",
};

export default meta;
type Story = StoryObj<typeof FilterChip>;

export const Default: Story = {
  args: { label: "Type: Fire", onRemove: () => undefined },
};

export const WithResultCount: Story = {
  render: () => (
    <div className="flex items-center gap-3">
      <FilterChip label="Type: Fire" onRemove={() => undefined} />
      <FilterChip label="Function: Draw" onRemove={() => undefined} />
      <ResultCount shown={20} total={57} />
    </div>
  ),
};
