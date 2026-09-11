import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Panel } from "./Panel";

describe("Panel", () => {
  it("renders a raised surface and merges caller classes", () => {
    render(
      <Panel className="space-y-3" data-testid="panel">
        Decklist surface
      </Panel>,
    );

    expect(screen.getByTestId("panel")).toHaveClass(
      "rounded-lg",
      "border",
      "border-border",
      "bg-surface-raised",
      "p-4",
      "sm:p-5",
      "space-y-3",
    );
    expect(screen.getByText("Decklist surface")).toBeInTheDocument();
  });
});
