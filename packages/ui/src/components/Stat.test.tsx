import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Stat } from "./Stat";
import { StatGrid } from "./StatGrid";

describe("Stat", () => {
  it("renders label, value, and optional detail with semantic markup and token classes", () => {
    const { container } = render(
      <Stat detail="Including Worlds 2026" label="Andrew Hedrick wins" value="3" />,
    );

    const wrapper = container.firstElementChild;
    expect(wrapper).toHaveClass(
      "rounded-xl",
      "border",
      "border-border/50",
      "bg-surface-raised",
      "p-4",
    );

    const term = screen.getByText("Andrew Hedrick wins");
    expect(term.tagName).toBe("DT");
    expect(term).toHaveClass("text-xs", "text-content-subtle", "uppercase", "tracking-wide");

    const value = screen.getByText("3");
    expect(value.tagName).toBe("DD");
    expect(value).toHaveClass("text-xl", "font-bold", "mt-1");

    const detail = screen.getByText("Including Worlds 2026");
    expect(detail.tagName).toBe("DD");
    expect(detail).toHaveClass("mt-1", "text-sm", "text-content-secondary");
  });

  it("omits the detail element when detail is omitted or blank", () => {
    const { container: omitted } = render(<Stat label="Turns" value="12" />);
    expect(omitted.querySelectorAll("dd")).toHaveLength(1);

    const { container: blank } = render(<Stat detail="   " label="Turns" value="12" />);
    expect(blank.querySelectorAll("dd")).toHaveLength(1);
    expect(screen.queryByText("   ")).not.toBeInTheDocument();
  });

  it("returns null for blank label or blank value", () => {
    const { container: blankLabel } = render(<Stat label="   " value="12" />);
    expect(blankLabel).toBeEmptyDOMElement();

    const { container: blankValue } = render(<Stat label="Turns" value="  " />);
    expect(blankValue).toBeEmptyDOMElement();
  });

  it("merges caller classes without dropping the default card classes", () => {
    render(<Stat className="col-span-2" label="Turns" value="12" />);
    const wrapper = screen.getByText("Turns").parentElement;
    expect(wrapper).toHaveClass(
      "rounded-xl",
      "border",
      "border-border/50",
      "bg-surface-raised",
      "p-4",
      "col-span-2",
    );
  });
});

describe("StatGrid", () => {
  it("renders a dl with default responsive grid classes and merges caller classes", () => {
    const { container } = render(
      <StatGrid className="mb-8">
        <Stat label="Turns" value="12" />
      </StatGrid>,
    );

    const grid = container.querySelector("dl");
    expect(grid).not.toBeNull();
    expect(grid).toHaveClass(
      "not-prose",
      "grid",
      "grid-cols-2",
      "gap-4",
      "md:grid-cols-4",
      "mb-8",
    );
  });
});
