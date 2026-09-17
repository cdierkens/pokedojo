import { render, screen } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { describe, expect, it } from "vitest";

import CardDetailRoute, { meta } from "~/routes/cards.$setCode.$collectorNumber";

const CHARIZARD = {
  abilities: [{ effect: "Once during your turn", name: "Infernal Reign", type: "Ability" }],
  attacks: [{ cost: ["Fire", "Fire"], damage: "180", effect: "Discard an Energy.", name: "Burning Dark" }],
  effect: null,
  energyType: null,
  evolveFrom: "Charmeleon",
  hp: 330,
  image: null,
  localId: "076",
  name: "Charizard ex",
  rarity: "Double Rare",
  regulationMark: "H",
  resistances: [{ type: "Water", value: "-30" }],
  retreat: 2,
  setId: "sv08",
  setName: "Surging Sparks",
  stage: "Stage 2",
  subtypes: ["ex"],
  suffix: "ex",
  trainerType: null,
  types: ["Fire"],
  weaknesses: [{ type: "Lightning", value: "×2" }],
};

async function renderDetail(overrides?: Record<string, unknown>) {
  const Stub = createRoutesStub([
    {
      Component: CardDetailRoute,
      loader: () => ({
        card: CHARIZARD,
        collectorNumber: "76",
        legality: { expanded: true, standard: true },
        related: [
          {
            name: "Charizard ex",
            rarity: "Double Rare",
            ref: { collectorNumber: "26", setCode: "OBF" },
            set: { liveCode: "OBF", name: "Obsidian Flames", releaseDate: "", tcgdexId: "sv03" },
            supertype: "Pokémon",
          },
        ],
        setCode: "SSP",
        ...overrides,
      }),
      path: "/cards/:setCode/:collectorNumber",
    },
  ]);
  render(<Stub initialEntries={["/cards/SSP/76"]} />);
  await screen.findByRole("heading", { level: 1, name: "Charizard ex" });
}

describe("CardDetailRoute", () => {
  it("renders the card name, set breadcrumb, and legality", async () => {
    await renderDetail();

    expect(screen.getByRole("heading", { level: 1, name: "Charizard ex" })).toBeInTheDocument();
    expect(screen.getAllByText("Surging Sparks").length).toBeGreaterThan(0);
    expect(screen.getByText("Standard")).toBeInTheDocument();
  });

  it("renders the full card face and related prints as card links", async () => {
    await renderDetail();

    expect(screen.getByText("HP 330")).toBeInTheDocument();
    expect(screen.getByText("Infernal Reign")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Other prints" })).toBeInTheDocument();
    const relatedLink = screen.getByRole("link", { name: /Charizard ex/ });
    expect(relatedLink).toHaveAttribute("href", "/cards/OBF/26");
    expect(screen.getByText(/Obsidian Flames · 26 · Double Rare/)).toBeInTheDocument();
  });

  it("links companion-set prints by tcgdex doc id, not the shared Live code", async () => {
    await renderDetail({
      related: [
        {
          docId: "30th-c-001",
          name: "Charizard",
          ref: { collectorNumber: "1", setCode: "30C" },
          set: { liveCode: "30C", name: "Classic Collection", releaseDate: "", tcgdexId: "30th-c" },
          supertype: "Pokémon",
        },
      ],
    });
    const link = screen.getByRole("link", { name: /Charizard/ });
    expect(link).toHaveAttribute("href", "/cards/30th-c/001");
  });

  it("omits the related-prints section when there are none", async () => {
    await renderDetail({ related: [] });

    expect(screen.queryByRole("heading", { level: 2, name: "Other prints" })).not.toBeInTheDocument();
  });

  it("returns a not-found title when the loader 404s", () => {
    const tags = meta({ loaderData: undefined });
    expect(tags[0]).toMatchObject({ title: "Card Not Found | PokeDojo" });
  });
});
