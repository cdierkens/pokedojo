import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ConfettiRain } from "./ConfettiRain";

describe("ConfettiRain", () => {
  it("renders a fixed pointer-events-none decorative canvas and exits when 2d context is unavailable", () => {
    const getContext = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockReturnValue(null);

    const { container } = render(<ConfettiRain />);
    const canvas = container.querySelector("canvas");

    expect(canvas).not.toBeNull();
    expect(canvas).toHaveAttribute("aria-hidden", "true");
    expect(canvas).toHaveClass("pointer-events-none", "fixed", "inset-0", "z-30", "opacity-60");
    expect(getContext).toHaveBeenCalledWith("2d");
    getContext.mockRestore();
  });
});
