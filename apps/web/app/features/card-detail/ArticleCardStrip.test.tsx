import type { CardFace } from "@pokedojo/logic";

import { render, screen } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { describe, expect, it } from "vitest";

import { ArticleCardStrip } from "./ArticleCardStrip";

function makeCard(name: string, localId: string): CardFace {
  return {
    abilities: null,
    attacks: null,
    effect: null,
    energyType: null,
    evolveFrom: null,
    hp: null,
    image: null,
    localId,
    name,
    rarity: "Double Rare",
    regulationMark: "I",
    resistances: null,
    retreat: null,
    setId: "sv09",
    setName: "Journey Together",
    stage: null,
    subtypes: ["ex"],
    suffix: "ex",
    trainerType: null,
    types: ["Darkness"],
    weaknesses: null,
  };
}

function renderStrip(refs: string, cards: Record<string, CardFace>) {
  const Stub = createRoutesStub([
    { Component: () => <h1>Card detail page</h1>, path: "/cards/:setCode/:collectorNumber" },
    { Component: () => <ArticleCardStrip cards={cards} refs={refs} />, path: "/" },
  ]);
  render(<Stub initialEntries={["/"]} />);
}

describe("ArticleCardStrip", () => {
  it("renders one linked card image per ref, in order", () => {
    renderStrip("JTG-98 JTG-27", {
      "JTG-27": makeCard("N's Darmanitan", "027"),
      "JTG-98": makeCard("N's Zoroark ex", "098"),
    });

    const links = screen.getAllByRole("link");
    expect(links.map((l) => l.getAttribute("href"))).toEqual(["/cards/JTG/98", "/cards/JTG/27"]);
    expect(screen.getByRole("img", { name: "N's Zoroark ex" })).toHaveAttribute(
      "src",
      "https://storage.googleapis.com/cdn.pokedojo.pro/sv09/098.jpg",
    );
  });

  it("falls back to the ref as the image name when the card is not prefetched", () => {
    renderStrip("ASC-155", {});
    expect(screen.getByRole("img", { name: "ASC 155" })).toBeInTheDocument();
  });

  it("renders nothing when no ref parses", () => {
    renderStrip("zoroark", {});
    expect(screen.queryByRole("list")).toBeNull();
  });
});
