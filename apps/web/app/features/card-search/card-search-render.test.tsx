import type { CardFunctionResult } from "@pokedojo/logic";

import { render, screen, within } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { describe, expect, it } from "vitest";

import CardSearchRoute from "~/routes/toolbelt.card-search";

const RESULT: CardFunctionResult = {
  card: {
    abilities: null,
    attacks: null,
    effect: "Switch in 1 of your opponent's Benched Pokémon to the Active Spot.",
    energyType: null,
    evolveFrom: null,
    hp: null,
    image: null,
    localId: "114",
    name: "Boss's Orders",
    rarity: "Uncommon",
    regulationMark: "I",
    resistances: null,
    retreat: null,
    setId: "me01",
    setName: "Mega Evolution",
    stage: null,
    subtypes: null,
    suffix: null,
    trainerType: "Supporter",
    types: null,
    weaknesses: null,
  },
  cardId: "me01-114",
  category: "trainer",
  matchedArchetypes: [{ archetype: "Dragapult Dusknoir", inclusion: 0.5 }],
  matchedEntries: [
    {
      confidence: 1,
      function: "gust",
      primary: true,
      scope: "bench-to-active",
      source: "supporter",
      strength: 0.95,
      target: "opponent-pokemon",
    },
    {
      confidence: 0.8,
      function: "draw",
      primary: false,
      scope: null,
      source: "supporter",
      strength: 0.4,
      target: null,
    },
  ],
  name: "Boss's Orders",
  playRate: 0.42,
  regulationMark: "I",
  score: 0.9,
  setName: "Mega Evolution",
  stage: null,
  types: null,
};

const EMPTY_SEARCH = {
  facets: "",
  freeTextForVector: "",
  q: "",
  results: [],
  ruleset: "standard",
  textFacets: "",
  tilt: "none",
  totalMatching: 0,
};

function renderSearch(
  overrides: Partial<Omit<typeof EMPTY_SEARCH, "results">> & { results?: CardFunctionResult[] } = {},
) {
  const Stub = createRoutesStub([
    {
      Component: CardSearchRoute,
      HydrateFallback: () => null,
      loader: () => ({ ...EMPTY_SEARCH, ...overrides }),
      path: "/toolbelt/card-search",
    },
  ]);
  render(<Stub initialEntries={["/toolbelt/card-search"]} />);
}

describe("Card Search render", () => {
  it("renders the search form with no results and no empty state before a query", async () => {
    renderSearch();

    expect(await screen.findByRole("heading", { level: 1, name: /Card Search/i })).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/what accelerates energy/i)).toBeInTheDocument();
    expect(screen.getByLabelText("Ruleset")).toHaveValue("standard");
    expect(screen.getByRole("button", { name: "Filters" })).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.queryByText(/No matches/i)).not.toBeInTheDocument();
  });

  it("renders result count, card face, matched functions, play rate, and archetype usage", async () => {
    renderSearch({
      q: "heal",
      results: [RESULT],
      textFacets: "pfn=gust:opponent-pokemon",
      totalMatching: 1,
    });

    expect(await screen.findByText("1 card")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3, name: "Boss's Orders" })).toBeInTheDocument();
    expect(screen.getByText(/★ gust → opponent-pokemon/)).toHaveTextContent("Supporter");
    expect(screen.getByText("draw")).toBeInTheDocument();
    expect(screen.getByText("in ~42% of decks")).toBeInTheDocument();
    expect(screen.getByText("in Dragapult Dusknoir 50%")).toBeInTheDocument();

    const activeFilters = screen.getByRole("list", { name: "Active filters" });
    expect(within(activeFilters).getByText("Gust → opponent-pokemon")).toHaveAttribute(
      "title",
      "From your search text",
    );
    expect(within(activeFilters).queryByRole("button", { name: /Remove Gust/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Clear search text" })).toBeInTheDocument();
  });

  it("renders an empty state with the query when nothing matches", async () => {
    renderSearch({ q: "nothing", totalMatching: 0 });

    expect(await screen.findByText("No matches for “nothing”")).toBeInTheDocument();
    expect(screen.getByText("Try a different phrasing or a more specific function.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Clear filters" })).not.toBeInTheDocument();
  });

  it("renders removable clicked-filter chips and a clear-filters action when filters match nothing", async () => {
    renderSearch({ facets: "cat=trainer", totalMatching: 0 });

    expect(await screen.findByText("No matches for these filters")).toBeInTheDocument();
    expect(
      screen.getByText("Nothing in the pool matches every filter. Try removing one."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Clear filters" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Filters, 1 active" })).toBeInTheDocument();

    const activeFilters = screen.getByRole("list", { name: "Active filters" });
    expect(within(activeFilters).getByText("Trainer")).toBeInTheDocument();
    expect(within(activeFilters).getByRole("button", { name: "Remove Trainer" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Clear all" })).toBeInTheDocument();
  });
});
