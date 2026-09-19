import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { FilterChip } from "./FilterChip";

describe("FilterChip", () => {
  it("shows the label and calls onRemove from an accessible button", async () => {
    const onRemove = vi.fn();
    render(<FilterChip label="Type: Fire" onRemove={onRemove} />);

    expect(screen.getByText("Type: Fire")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Remove Type: Fire" }));
    expect(onRemove).toHaveBeenCalledTimes(1);
  });
});
