import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { Image } from "../components/Image";

const imgProto = HTMLImageElement.prototype;

function stubCompleteImage(complete: boolean, naturalWidth: number): () => void {
  const completeDesc = Object.getOwnPropertyDescriptor(imgProto, "complete");
  const widthDesc = Object.getOwnPropertyDescriptor(imgProto, "naturalWidth");
  Object.defineProperty(imgProto, "complete", { configurable: true, get: () => complete });
  Object.defineProperty(imgProto, "naturalWidth", { configurable: true, get: () => naturalWidth });
  return () => {
    if (completeDesc) Object.defineProperty(imgProto, "complete", completeDesc);
    else Reflect.deleteProperty(imgProto, "complete");
    if (widthDesc) Object.defineProperty(imgProto, "naturalWidth", widthDesc);
    else Reflect.deleteProperty(imgProto, "naturalWidth");
  };
}

describe("Image", () => {
  let restore: (() => void) | undefined;

  afterEach(() => {
    restore?.();
    restore = undefined;
  });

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

  it("reveals a cached image that finished loading before React attached onLoad", () => {
    restore = stubCompleteImage(true, 300);

    render(<Image alt="Charizard ex" src="/cached.png" />);

    expect(screen.queryByTestId("image-skeleton")).not.toBeInTheDocument();
    expect(screen.getByAltText("Charizard ex")).not.toHaveClass("invisible");
  });

  it("shows the error fallback for a cached image that failed to load", () => {
    restore = stubCompleteImage(true, 0);

    render(<Image alt="Charizard ex" src="/cached-broken.png" />);

    expect(screen.getByAltText("Charizard ex")).toHaveClass("invisible");
    expect(screen.getByTestId("image-fallback")).toBeInTheDocument();
  });

  it("renders art-directed picture sources before the fallback image", () => {
    const { container } = render(
      <Image
        alt="Slideshow"
        sources={[
          {
            height: 1688,
            media: "(max-width: 767px)",
            srcSet: "/mobile.png",
            width: 780,
          },
        ]}
        src="/desktop.png"
      />,
    );

    const picture = container.querySelector("picture");
    expect(picture).not.toBeNull();
    const source = picture?.querySelector("source");
    expect(source).toHaveAttribute("media", "(max-width: 767px)");
    expect(source).toHaveAttribute("srcset", "/mobile.png");
    expect(source).toHaveAttribute("width", "780");
    expect(source).toHaveAttribute("height", "1688");
    expect(picture?.querySelector("img")).toHaveAttribute("src", "/desktop.png");
  });
});