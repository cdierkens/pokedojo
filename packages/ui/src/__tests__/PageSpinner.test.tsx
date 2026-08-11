import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PageSpinner } from "../components/PageSpinner";

describe("PageSpinner", () => {
  it("renders a spinner", () => {
    render(<PageSpinner />);

    const container = screen.getByRole("status");
    expect(container.querySelector("svg")).toBeInTheDocument();
  });

  it("renders a label when provided", () => {
    render(<PageSpinner label="Loading decks…" />);

    expect(screen.getByText("Loading decks…")).toBeInTheDocument();
  });

  it("renders default label when none provided", () => {
    render(<PageSpinner />);

    expect(screen.getByText("Loading…")).toBeInTheDocument();
  });
});
