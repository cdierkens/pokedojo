import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Spinner } from "../components/Spinner";

describe("Spinner", () => {
  it("renders a spinner", () => {
    render(<Spinner />);

    expect(screen.getByRole("status").querySelector("svg")).toBeInTheDocument();
  });

  it("labels itself for screen readers by default", () => {
    render(<Spinner />);

    expect(screen.getByText("Loading")).toBeInTheDocument();
  });

  it("takes a custom label", () => {
    render(<Spinner label="Saving deck…" />);

    expect(screen.getByText("Saving deck…")).toBeInTheDocument();
  });

  it("renders no live region when the label is empty", () => {
    // Callers that sit beside their own text pass "" so the busy state isn't
    // announced twice. An empty role="status" is a second live region.
    const { container } = render(<Spinner label="" />);

    expect(container.querySelector('[role="status"]')).toBeNull();
    expect(container.querySelector("svg")).toBeInTheDocument();
  });

  it("hides the icon from assistive tech", () => {
    render(<Spinner />);

    expect(screen.getByRole("status").querySelector("svg")).toHaveAttribute("aria-hidden");
  });
});
