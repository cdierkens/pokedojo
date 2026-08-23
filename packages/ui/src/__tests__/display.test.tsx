import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Badge } from "../components/Badge";
import { EmptyState } from "../components/EmptyState";
import { Skeleton } from "../components/Skeleton";

describe("Badge", () => {
  it("renders its label", () => {
    render(<Badge variant="info">New</Badge>);

    expect(screen.getByText("New")).toBeInTheDocument();
  });
});

describe("Skeleton", () => {
  it("renders a shimmer placeholder", () => {
    render(<Skeleton data-testid="skeleton" />);

    expect(screen.getByTestId("skeleton")).toBeInTheDocument();
    expect(screen.getByTestId("skeleton").className).toMatch(/animate-pulse/);
  });
});

describe("EmptyState", () => {
  it("renders title, description, and action", () => {
    render(
      <EmptyState
        action={<button type="button">Reset</button>}
        description='No results for "pikachu"'
        title="No matches"
      />
    );

    expect(screen.getByText("No matches")).toBeInTheDocument();
    expect(screen.getByText('No results for "pikachu"')).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reset" })).toBeInTheDocument();
  });
});
