import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Dialog } from "./Dialog";

describe("Dialog", () => {
  it("renders title, description, body and footer when open", () => {
    render(
      <Dialog
        description="Narrow the results"
        footer={<button type="button">Apply</button>}
        onOpenChange={vi.fn()}
        open
        title="Filters"
      >
        <p>Body</p>
      </Dialog>,
    );

    expect(screen.getByRole("dialog", { name: "Filters" })).toBeInTheDocument();
    expect(screen.getByText("Narrow the results")).toBeInTheDocument();
    expect(screen.getByText("Body")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Apply" })).toBeInTheDocument();
  });

  it("renders nothing when closed", () => {
    render(
      <Dialog onOpenChange={vi.fn()} open={false} title="Filters">
        <p>Body</p>
      </Dialog>,
    );

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
