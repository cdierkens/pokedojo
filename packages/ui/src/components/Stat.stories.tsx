import type { Meta, StoryObj } from "@storybook/react";

import { Stat } from "./Stat";
import { StatGrid } from "./StatGrid";

const meta: Meta<typeof Stat> = {
  component: Stat,
  parameters: {
    layout: "padded",
  },
  tags: ["autodocs"],
  title: "Atoms/Stat",
};

export default meta;
type Story = StoryObj<typeof Stat>;

export const Grid: Story = {
  args: {
    label: "Official events",
    value: "37",
  },
  render: () => (
    <StatGrid>
      <Stat label="Official events" value="37" />
      <Stat label="Host countries" value="19" />
      <Stat label="Player entries" value="67,973" />
      <Stat detail="Including Worlds 2026" label="Andrew Hedrick wins" value="3" />
    </StatGrid>
  ),
};
