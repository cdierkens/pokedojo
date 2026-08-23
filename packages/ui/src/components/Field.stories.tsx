import type { Meta, StoryObj } from "@storybook/react";

import { Field } from "./Field";
import { Input } from "./Input";
import { Select } from "./Select";
import { Textarea } from "./Textarea";

const meta: Meta<typeof Field> = {
  component: Field,
  parameters: { layout: "centered" },
  tags: ["autodocs"],
  title: "Atoms/Field",
};

export default meta;
type Story = StoryObj<typeof Field>;

export const TextInput: Story = {
  args: {
    children: <Input id="email" placeholder="you@example.com" />,
    description: "We will never share it.",
    htmlFor: "email",
    label: "Email",
  },
};

export const WithError: Story = {
  args: {
    children: <Input id="email-error" />,
    error: "Email is required",
    htmlFor: "email-error",
    label: "Email",
  },
};

export const SelectField: Story = {
  args: {
    children: (
      <Select id="archetype">
        <option value="gardevoir">Gardevoir ex</option>
      </Select>
    ),
    htmlFor: "archetype",
    label: "Archetype",
  },
};

export const TextareaField: Story = {
  args: {
    children: <Textarea id="decklist" placeholder="Paste TCG Live export…" />,
    htmlFor: "decklist",
    label: "Decklist",
  },
};
