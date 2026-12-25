import type { Meta, StoryObj } from "@storybook/react";

import { useState } from "react";

import type { ComboboxOption } from "./Combobox";

import { Combobox } from "./Combobox";

const OPTIONS: readonly ComboboxOption[] = [
  { id: "ultra-ball", label: "Ultra Ball" },
  { id: "ultra-ball-ex", label: "Ultra Ball ex" },
  { id: "nest-ball", label: "Nest Ball" },
  { id: "professors-research", label: "Professor's Research" },
];

const meta: Meta<typeof Combobox> = {
  component: Combobox,
  parameters: { layout: "centered" },
  tags: ["autodocs"],
  title: "Atoms/Combobox",
};

export default meta;
type Story = StoryObj<typeof Combobox>;

function ControlledCombobox(props: {
  readonly emptyMessage?: string;
  readonly isLoading?: boolean;
  readonly options: readonly ComboboxOption[];
}) {
  const [value, setValue] = useState("");
  return (
    <div className="w-72">
      <Combobox
        aria-label="Card name"
        emptyMessage={props.emptyMessage}
        isLoading={props.isLoading}
        onInputChange={setValue}
        onSelect={(option) => setValue(option.label)}
        options={props.options}
        placeholder="Type a card name"
        value={value}
      />
    </div>
  );
}

export const Default: Story = {
  render: () => <ControlledCombobox options={OPTIONS} />,
};

export const Loading: Story = {
  render: () => <ControlledCombobox isLoading options={[]} />,
};

export const Empty: Story = {
  render: () => <ControlledCombobox emptyMessage="No matching card names" options={[]} />,
};
