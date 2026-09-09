import { render, screen } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { describe, expect, it } from "vitest";

import { DeckList } from "./DeckList";

const DECKLIST = {
  sections: [
    {
      entries: [
        { count: 4, name: "N's Zorua", ref: { collectorNumber: "97", setCode: "JTG" } },
        { count: 2, name: "N's Zekrom", ref: { collectorNumber: "155", setCode: "ASC" } },
      ],
      type: "Pokémon" as const,
    },
    {
      entries: [
        { count: 1, name: "Special Red Card", ref: { collectorNumber: "82", setCode: "SWSH" } },
      ],
      type: "Trainer" as const,
    },
  ],
};

const Stub = createRoutesStub([
  { Component: () => <h1>Card detail page</h1>, path: "/cards/:setCode/:collectorNumber" },
  { Component: () => <DeckList decklist={DECKLIST} />, path: "/" },
]);

describe("DeckList", () => {
  it("renders section headers with totals", () => {
    render(<Stub initialEntries={["/"]} />);
    expect(screen.getByRole("heading", { name: "Pokémon6" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Trainer1" })).toBeInTheDocument();
  });

  it("renders a row with count, thumbnail, and a CardLink to the card detail page", () => {
    const { container } = render(<Stub initialEntries={["/"]} />);
    const link = screen.getByRole("link", { name: "N's Zorua" });
    expect(link).toHaveAttribute("href", "/cards/JTG/97");
    expect(screen.getByText("4")).toBeInTheDocument();
    const img = container.querySelector("img");
    expect(img?.src).toBe("https://storage.googleapis.com/cdn.pokedojo.pro/sv09/097.jpg");
  });

  it("renders a legacy row without a thumbnail image", () => {
    const { container } = render(<Stub initialEntries={["/"]} />);
    expect(screen.getByRole("link", { name: "Special Red Card" })).toBeInTheDocument();
    const imgs = container.querySelectorAll("img");
    expect(imgs).toHaveLength(2); // only self-hosted JTG and ASC rows
  });

  it("renders an empty state for an empty decklist", () => {
    const EmptyStub = createRoutesStub([
      { Component: () => <DeckList decklist={{ sections: [] }} />, path: "/" },
    ]);
    render(<EmptyStub initialEntries={["/"]} />);
    expect(screen.getByText("No cards")).toBeInTheDocument();
  });
});
