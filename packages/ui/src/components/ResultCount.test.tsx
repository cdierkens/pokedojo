import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ResultCount } from "./ResultCount";

describe("ResultCount", () => {
  it("reports shown vs total", () => {
    render(<ResultCount shown={20} total={57} />);
    expect(screen.getByRole("status")).toHaveTextContent("Top 20 of 57 cards");
  });

  it("reports an exact match when everything is shown", () => {
    render(<ResultCount shown={4} total={4} />);
    expect(screen.getByRole("status")).toHaveTextContent("4 cards");
  });

  it("uses singular for one card", () => {
    render(<ResultCount shown={1} total={1} />);
    expect(screen.getByRole("status")).toHaveTextContent("1 card");
  });
});
