import type { Meta, StoryObj } from "@storybook/react";

import { Tab, TabList, TabPanel, Tabs } from "./Tabs";

const meta: Meta<typeof Tabs> = {
  component: Tabs,
  parameters: { layout: "centered" },
  tags: ["autodocs"],
  title: "Atoms/Tabs",
};

export default meta;
type Story = StoryObj<typeof Tabs>;

export const Default: Story = {
  render: () => (
    <Tabs className="w-80">
      <TabList aria-label="Sections">
        <Tab id="matches">Matches</Tab>
        <Tab id="settings">Settings</Tab>
        <Tab id="help">
          Help <span aria-label="Needs attention" className="h-1.5 w-1.5 rounded-full bg-status-critical" />
        </Tab>
      </TabList>
      <TabPanel className="p-3 text-sm text-content-secondary" id="matches">Match rows</TabPanel>
      <TabPanel className="p-3 text-sm text-content-secondary" id="settings">Settings form</TabPanel>
      <TabPanel className="p-3 text-sm text-content-secondary" id="help">Help</TabPanel>
    </Tabs>
  ),
};
