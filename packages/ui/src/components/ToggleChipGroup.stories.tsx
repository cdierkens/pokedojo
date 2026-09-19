import type { Meta, StoryObj } from "@storybook/react";

import { useState } from "react";

import { ToggleChipGroup } from "./ToggleChipGroup";

const meta: Meta<typeof ToggleChipGroup> = {
  component: ToggleChipGroup,
  parameters: { layout: "padded" },
  tags: ["autodocs"],
  title: "Atoms/ToggleChipGroup",
};

export default meta;
type Story = StoryObj<typeof ToggleChipGroup>;

function Demo() {
  const [value, setValue] = useState<ReadonlySet<string>>(new Set(["fire"]));
  return (
    <ToggleChipGroup
      aria-label="Type"
      onChange={setValue}
      options={[
        { label: "Fire", value: "fire" },
        { label: "Water", value: "water" },
        { label: "Lightning", value: "lightning" },
      ]}
      value={value}
    />
  );
}

export const Default: Story = { render: () => <Demo /> };
