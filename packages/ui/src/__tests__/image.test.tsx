import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Image } from "../components/Image";

describe("Image", () => {
  it("shows a skeleton and keeps the image invisible while loading", () => {
    render(<Image alt="Charizard ex" className="h-56 w-40" src="/card.png" />);

    expect(screen.getByTestId("image-skeleton")).toBeInTheDocument();
    expect(screen.getByAltText("Charizard ex")).toHaveClass("invisible");
  });

  it("reveals the image once it loads", () => {
    render(<Image alt="Charizard ex" src="/card.png" />);

    fireEvent.load(screen.getByAltText("Charizard ex"));

    expect(screen.queryByTestId("image-skeleton")).not.toBeInTheDocument();
    expect(screen.getByAltText("Charizard ex")).not.toHaveClass("invisible");
  });

  it("shows the error fallback when the image fails to load", () => {
    render(<Image alt="Charizard ex" src="/broken.png" />);

    fireEvent.error(screen.getByAltText("Charizard ex"));

    expect(screen.getByAltText("Charizard ex")).toHaveClass("invisible");
    expect(screen.getByTestId("image-fallback")).toBeInTheDocument();
  });
});