import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { Tab, TabList, TabPanel, Tabs } from "./Tabs";

function Demo() {
  return (
    <Tabs>
      <TabList aria-label="Sections">
        <Tab id="matches">Matches</Tab>
        <Tab id="settings">Settings</Tab>
      </TabList>
      <TabPanel id="matches">Match rows</TabPanel>
      <TabPanel id="settings">Settings form</TabPanel>
    </Tabs>
  );
}

describe("Tabs", () => {
  it("selects the first tab and shows its panel", () => {
    render(<Demo />);
    expect(screen.getByRole("tab", { name: "Matches" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Match rows");
  });

  it("moves selection with the arrow keys", async () => {
    render(<Demo />);
    await userEvent.click(screen.getByRole("tab", { name: "Matches" }));
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "Settings" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Settings form");
  });

  it("uses semantic text tokens", () => {
    render(<Demo />);
    expect(screen.getByRole("tab", { name: "Settings" }).className).toMatch(/text-content-secondary/);
  });
});
