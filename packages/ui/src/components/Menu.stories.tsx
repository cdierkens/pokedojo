import type { Meta, StoryObj } from "@storybook/react";

import { Menu, MenuItem } from "./Menu";

const meta: Meta<typeof Menu> = {
  component: Menu,
  parameters: { layout: "centered" },
  tags: ["autodocs"],
  title: "Atoms/Menu",
};

export default meta;
type Story = StoryObj<typeof Menu>;

export const Overflow: Story = {
  render: () => (
    <Menu label="Match actions">
      <MenuItem>Copy Battle Log</MenuItem>
      <MenuItem>Show in Finder</MenuItem>
      <MenuItem tone="critical">Delete…</MenuItem>
    </Menu>
  ),
};
