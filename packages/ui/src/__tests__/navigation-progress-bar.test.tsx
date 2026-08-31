import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { NavigationProgressBar } from "../components/NavigationProgressBar";

describe("NavigationProgressBar", () => {
  it("is visually hidden and aria-hidden when inactive", () => {
    render(<NavigationProgressBar active={false} />);

    const bar = screen.getByRole("progressbar", { hidden: true });
    expect(bar).toHaveAttribute("aria-hidden", "true");
    expect(bar.className).toContain("opacity-0");
  });

  it("is visible and exposed to assistive tech when active", () => {
    render(<NavigationProgressBar active={true} />);

    const bar = screen.getByRole("progressbar");
    expect(bar).toHaveAttribute("aria-hidden", "false");
    expect(bar.className).toContain("opacity-100");
  });

  it("accepts a className override for positioning", () => {
    render(<NavigationProgressBar active={true} className="top-16" />);

    const bar = screen.getByRole("progressbar");
    expect(bar.className).toContain("top-16");
    expect(bar.className).not.toContain("top-0");
  });
});
