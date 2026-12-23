import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ArticleFigure } from "./ArticleFigure";

describe("ArticleFigure", () => {
  it("renders the image with dimensions and a caption", () => {
    render(
      <ArticleFigure
        alt="The deck page with the Add game panel open"
        caption="Paste a TCG Live log on the deck page."
        height={1800}
        src="/images/articles/track-matches-deck-workshop/01-paste-game.png"
        width={2560}
      />,
    );

    const image = screen.getByRole("img", { name: "The deck page with the Add game panel open" });
    expect(image).toHaveAttribute("src", "/images/articles/track-matches-deck-workshop/01-paste-game.png");
    expect(image).toHaveAttribute("width", "2560");
    expect(image).toHaveAttribute("height", "1800");
    expect(image).toHaveAttribute("loading", "lazy");
    expect(screen.getByText("Paste a TCG Live log on the deck page.")).toBeInTheDocument();
  });

  it("renders nothing when the image is outside the article image path", () => {
    const { container } = render(
      <ArticleFigure alt="Something" caption="A caption" height={100} src="/images/logo.png" width={100} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("renders nothing when alt or caption is blank", () => {
    const missingAlt = render(
      <ArticleFigure
        alt="  "
        caption="A caption"
        height={100}
        src="/images/articles/track-matches-deck-workshop/01-paste-game.png"
        width={100}
      />,
    );
    expect(missingAlt.container).toBeEmptyDOMElement();

    const missingCaption = render(
      <ArticleFigure
        alt="Alt text"
        caption=""
        height={100}
        src="/images/articles/track-matches-deck-workshop/01-paste-game.png"
        width={100}
      />,
    );
    expect(missingCaption.container).toBeEmptyDOMElement();
  });
});
