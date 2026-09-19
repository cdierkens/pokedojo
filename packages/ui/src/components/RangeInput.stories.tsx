import type { Meta, StoryObj } from "@storybook/react";

import { useState } from "react";

import { RangeInput, type RangeValue } from "./RangeInput";

const meta: Meta<typeof RangeInput> = {
  component: RangeInput,
  parameters: { layout: "padded" },
  tags: ["autodocs"],
  title: "Atoms/RangeInput",
};

export default meta;
type Story = StoryObj<typeof RangeInput>;

function Demo() {
  const [value, setValue] = useState<RangeValue>({ min: 60 });
  return <RangeInput label="HP" onChange={setValue} value={value} />;
}

export const Default: Story = { render: () => <Demo /> };
