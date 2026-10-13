import type { Meta, StoryObj } from "@storybook/react";

import { Checkbox } from "./Checkbox";
import { Switch } from "./Switch";

export default {
  component: Checkbox,
  parameters: { layout: "centered" },
  tags: ["autodocs"],
  title: "Atoms/Toggles",
} satisfies Meta<typeof Checkbox>;

type Story = StoryObj<typeof Checkbox>;

export const CheckboxDefault: Story = {
  render: () => <Checkbox>Remember me</Checkbox>,
};

export const CheckboxSelected: Story = {
  render: () => <Checkbox defaultSelected>Opted in</Checkbox>,
};

export const CheckboxIndeterminate: Story = {
  render: () => <Checkbox isIndeterminate>Select all</Checkbox>,
};

export const SwitchDefault: Story = {
  render: () => <Switch aria-label="Dark mode">Dark mode</Switch>,
};

export const SwitchOn: Story = {
  render: () => (
    <Switch aria-label="Dark mode" defaultSelected>
      Dark mode
    </Switch>
  ),
};
