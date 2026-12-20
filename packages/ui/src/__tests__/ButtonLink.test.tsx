import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ButtonLink } from "../components/Button";

describe("ButtonLink", () => {
  it("renders an accessible link with button styling and href", () => {
    render(
      <ButtonLink href="/toolbelt" size="lg" variant="outline">
        Explore
      </ButtonLink>,
    );

    const link = screen.getByRole("link", { name: "Explore" });
    expect(link).toHaveAttribute("href", "/toolbelt");
    expect(link).toHaveClass("inline-flex", "h-12", "border-input", "focus-visible:ring-2");
    expect(link).not.toHaveAttribute("type");
  });
});
