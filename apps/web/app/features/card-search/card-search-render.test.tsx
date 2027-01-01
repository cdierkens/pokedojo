import type { CardFunctionResult } from "@pokedojo/logic";

import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Deferred, Effect } from "effect";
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
  printing: {
    addable: true,
    collectorNumber: "114",
    liveCode: "ME01",
    ref: { collectorNumber: "114", setCode: "ME01" },
    setReleaseDate: null,
  },
  regulationMark: "I",
  score: 0.9,
  setName: "Mega Evolution",
  stage: null,
  types: null,
};

interface SearchLoaderData {
  facets: string;
  freeTextForVector: string;
  q: string;
  results: CardFunctionResult[];
  ruleset: string;
  textFacets: string;
  tilt: string;
  totalMatching: number;
}

const EMPTY_SEARCH: SearchLoaderData = {
  facets: "",
  freeTextForVector: "",
  q: "",
  results: [],
  ruleset: "standard",
  textFacets: "",
  tilt: "none",
  totalMatching: 0,
};

function renderSearch(overrides: Partial<SearchLoaderData> = {}) {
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
  it("renders the labeled static example and action before a query", async () => {
    renderSearch();

    expect(await screen.findByRole("heading", { level: 1, name: /Card Search/i })).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/what accelerates energy/i)).toBeInTheDocument();
    expect(screen.getByLabelText("Ruleset")).toHaveValue("standard");
    expect(screen.getByRole("button", { name: "Filters" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Example result" })).toBeInTheDocument();
    expect(screen.getByText("Example")).toBeInTheDocument();
    expect(screen.getByText("Sample data, not a live result.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3, name: "Boss's Orders" })).toBeInTheDocument();
    expect(screen.getByText(/★ gust → opponent-pokemon/)).toHaveTextContent("Supporter");
    expect(screen.getByText("in ~91% of decks")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See gust cards in Standard" })).toHaveAttribute(
      "href",
      "/toolbelt/card-search?fn=gust&ruleset=standard",
    );
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.queryByText(/No matches/i)).not.toBeInTheDocument();
  });

  it("hides the static example when a query is active", async () => {
    renderSearch({ q: "heal", results: [RESULT], totalMatching: 1 });

    expect(await screen.findByText("1 card")).toBeInTheDocument();
    expect(screen.queryByText("Sample data, not a live result.")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "See gust cards in Standard" })).not.toBeInTheDocument();
  });

  it("hides the static example when a filter is active", async () => {
    renderSearch({ facets: "cat=trainer", totalMatching: 0 });

    expect(await screen.findByText("No matches for these filters")).toBeInTheDocument();
    expect(screen.queryByText("Sample data, not a live result.")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "See gust cards in Standard" })).not.toBeInTheDocument();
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

  it("shows the searching state while a new search is loading", async () => {
    const deferred = await Effect.runPromise(Deferred.make<SearchLoaderData>());
    let calls = 0;
    const Stub = createRoutesStub([
      {
        Component: CardSearchRoute,
        HydrateFallback: () => null,
        loader: () => {
          calls += 1;
          if (calls === 1) return EMPTY_SEARCH;
          return Effect.runPromise(Deferred.await(deferred));
        },
        path: "/toolbelt/card-search",
      },
    ]);
    render(<Stub initialEntries={["/toolbelt/card-search"]} />);

    const user = userEvent.setup();
    await user.type(await screen.findByPlaceholderText(/what accelerates energy/i), "heal");
    await user.click(screen.getByRole("button", { name: "Search" }));

    expect(await screen.findByText("Searching…")).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/what accelerates energy/i)).toBeDisabled();
    expect(screen.getByRole("button", { name: "Search" })).toBeDisabled();
    expect(screen.queryByText("1 card")).not.toBeInTheDocument();

    await Effect.runPromise(
      Deferred.succeed(deferred, { ...EMPTY_SEARCH, q: "heal", results: [RESULT], totalMatching: 1 }),
    );
    expect(await screen.findByText("1 card")).toBeInTheDocument();
  });

  it("removes a clicked filter chip by navigating with the remaining facets", async () => {
    const requestedUrls: string[] = [];
    const Stub = createRoutesStub([
      {
        Component: CardSearchRoute,
        HydrateFallback: () => null,
        loader: ({ request }) => {
          requestedUrls.push(new URL(request.url).search);
          return { ...EMPTY_SEARCH, facets: "cat=trainer&fn=gust", totalMatching: 0 };
        },
        path: "/toolbelt/card-search",
      },
    ]);
    render(<Stub initialEntries={["/toolbelt/card-search"]} />);

    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Remove Trainer" }));

    await waitFor(() => expect(requestedUrls).toHaveLength(2));
    expect(requestedUrls[1]).not.toContain("cat=trainer");
    expect(requestedUrls[1]).toContain("fn=gust");
  });
});
