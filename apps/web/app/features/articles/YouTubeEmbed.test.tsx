import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { YouTubeEmbed } from "./YouTubeEmbed";

describe("YouTubeEmbed", () => {
  it("renders a privacy-enhanced embed with the video id and start offset", () => {
    render(<YouTubeEmbed id="iEM8bQbnA90" start={17396} title="Piper vs Jaden" />);
    const frame = screen.getByTitle("Piper vs Jaden");
    expect(frame.getAttribute("src")).toBe("https://www.youtube-nocookie.com/embed/iEM8bQbnA90?start=17396");
  });

  it("omits the start query when no offset is given", () => {
    render(<YouTubeEmbed id="iEM8bQbnA90" title="Stream" />);
    expect(screen.getByTitle("Stream").getAttribute("src")).toBe("https://www.youtube-nocookie.com/embed/iEM8bQbnA90");
  });

  it("renders nothing for an invalid video id", () => {
    const { container } = render(<YouTubeEmbed id="not a valid id!" title="Bad" />);
    expect(container).toBeEmptyDOMElement();
  });

  it("links out to YouTube for users who cannot use the embed", () => {
    render(<YouTubeEmbed id="iEM8bQbnA90" start={60} title="Stream" />);
    expect(screen.getByRole("link", { name: /watch on youtube/i }).getAttribute("href")).toBe(
      "https://www.youtube.com/watch?v=iEM8bQbnA90&t=60s",
    );
  });
});
