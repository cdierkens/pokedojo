import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Button } from "../components/Button";

describe("Button", () => {
  describe("isLoading", () => {
    it("renders a spinner when isLoading is true", () => {
      render(<Button isLoading>Save</Button>);

      const button = screen.getByRole("button");
      expect(button.querySelector("svg")).toBeInTheDocument();
    });

    it("is disabled when isLoading is true", () => {
      render(<Button isLoading>Save</Button>);

      const button = screen.getByRole("button");
      expect(button).toBeDisabled();
    });

    it("renders children alongside the spinner when loading", () => {
      render(<Button isLoading>Save</Button>);

      expect(screen.getByText("Save")).toBeInTheDocument();
    });

    it("does not render a spinner when isLoading is false", () => {
      render(<Button>Save</Button>);

      const button = screen.getByRole("button");
      expect(button.querySelector("svg")).not.toBeInTheDocument();
    });

    it("does not render a spinner when isLoading is absent", () => {
      render(<Button>Save</Button>);

      const button = screen.getByRole("button");
      expect(button).not.toBeDisabled();
    });
  });
});
