import type { CardFace as CardFaceData } from "@pokedojo/logic";

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRoutesStub } from "react-router";
import { describe, expect, it } from "vitest";

import { CardLink } from "./CardLink";

const CHARIZARD: CardFaceData = {
  abilities: null,
  attacks: [{ cost: ["Fire", "Fire"], damage: "180", effect: "Discard an Energy from this Pokémon.", name: "Burning Dark" }],
  effect: null,
  energyType: null,
  evolveFrom: "Charmeleon",
  hp: 330,
  image: null,
  localId: "076",
  name: "Charizard ex",
  rarity: "Double Rare",
  regulationMark: "H",
  resistances: null,
  retreat: 2,
  setId: "sv08",
  setName: "Surging Sparks",
  stage: "Stage 2",
  subtypes: ["ex"],
  suffix: "ex",
  trainerType: null,
  types: ["Fire"],
  weaknesses: null,
};

const Stub = createRoutesStub([
  {
    Component: () => <h1>Card detail page</h1>,
    path: "/cards/:setCode/:collectorNumber",
  },
  {
    Component: () => (
      <>
        <CardLink cardRef={{ collectorNumber: "76", setCode: "SSP" }} name="Charizard ex" />
        <CardLink cardRef={{ collectorNumber: "146", setCode: "SV9" }}>
          <strong>Brock&apos;s Scouting</strong>
        </CardLink>
      </>
    ),
    path: "/",
  },
]);

describe("CardLink", () => {
  it("renders a link to the card detail page with the card name", () => {
    render(<Stub initialEntries={["/"]} />);

    const link = screen.getByRole("link", { name: "Charizard ex" });
    expect(link).toHaveAttribute("href", "/cards/SSP/76");
  });

  it("uses children as the inline label", () => {
    render(<Stub initialEntries={["/"]} />);

    const link = screen.getByRole("link", { name: "Brock's Scouting" });
    expect(link).toHaveAttribute("href", "/cards/SV9/146");
  });

  it("navigates to the card detail page on click", async () => {
    const user = userEvent.setup();
    render(<Stub initialEntries={["/"]} />);

    await user.click(screen.getByRole("link", { name: "Charizard ex" }));

    expect(screen.getByText("Card detail page")).toBeInTheDocument();
  });

  it("opens the hover preview for a prefetched card", async () => {
    const user = userEvent.setup();
    const StubWithCard = createRoutesStub([
      { Component: () => <h1>Card detail page</h1>, path: "/cards/:setCode/:collectorNumber" },
      {
        Component: () => <CardLink card={CHARIZARD} cardRef={{ collectorNumber: "76", setCode: "SSP" }} name="Charizard ex" />,
        path: "/",
      },
    ]);
    render(<StubWithCard initialEntries={["/"]} />);

    const link = screen.getByRole("link", { name: "Charizard ex" });
    await user.pointer([{ target: document.body }, { target: link }]);

    expect(await screen.findByText("HP 330")).toBeInTheDocument();
  });

  it("anchors hover previews to the right of the card link", async () => {
    const user = userEvent.setup();
    const StubWithCard = createRoutesStub([
      { Component: () => <h1>Card detail page</h1>, path: "/cards/:setCode/:collectorNumber" },
      {
        Component: () => <CardLink card={CHARIZARD} cardRef={{ collectorNumber: "76", setCode: "SSP" }} name="Charizard ex" />,
        path: "/",
      },
    ]);
    render(<StubWithCard initialEntries={["/"]} />);

    const link = screen.getByRole("link", { name: "Charizard ex" });
    await user.pointer([{ target: document.body }, { target: link }]);

    await screen.findByText("HP 330");
    expect(screen.getByRole("tooltip")).toHaveAttribute("data-placement", "right");
  });
});