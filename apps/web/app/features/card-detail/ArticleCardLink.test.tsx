import type { CardFace } from "@pokedojo/logic";

import { render, screen } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { describe, expect, it } from "vitest";

import { ArticleCardLink } from "./ArticleCardLink";

function makeCard(name: string): CardFace {
  return {
    abilities: null,
    attacks: null,
    effect: null,
    energyType: null,
    evolveFrom: null,
    hp: null,
    image: null,
    localId: "098",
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

describe("ArticleCardLink", () => {
  it("renders an MDX Card ref as an inline CardLink", () => {
    const Stub = createRoutesStub([
      { Component: () => <h1>Card detail page</h1>, path: "/cards/:setCode/:collectorNumber" },
      {
        Component: () => (
          <ArticleCardLink cards={{ "JTG-98": makeCard("N's Zoroark ex") }} ref="JTG-98">
            N&apos;s Zoroark ex
          </ArticleCardLink>
        ),
        path: "/",
      },
    ]);

    render(<Stub initialEntries={["/"]} />);

    expect(screen.getByRole("link", { name: "N's Zoroark ex" })).toHaveAttribute("href", "/cards/JTG/98");
  });

  it("defaults the label to the prefetched card name", () => {
    const Stub = createRoutesStub([
      { Component: () => <h1>Card detail page</h1>, path: "/cards/:setCode/:collectorNumber" },
      {
        Component: () => <ArticleCardLink cards={{ "MEG-140": makeCard("Alakazam") }} ref="MEG-140" />,
        path: "/",
      },
    ]);

    render(<Stub initialEntries={["/"]} />);

    expect(screen.getByRole("link", { name: "Alakazam" })).toHaveAttribute("href", "/cards/MEG/140");
  });

  it("finds prefetched cards when the MDX ref uses numeric padding", () => {
    const Stub = createRoutesStub([
      { Component: () => <h1>Card detail page</h1>, path: "/cards/:setCode/:collectorNumber" },
      {
        Component: () => <ArticleCardLink cards={{ "SSP-76": makeCard("Charizard ex") }} ref="SSP-076" />,
        path: "/",
      },
    ]);

    render(<Stub initialEntries={["/"]} />);

    expect(screen.getByRole("link", { name: "Charizard ex" })).toHaveAttribute("href", "/cards/SSP/076");
  });
});
