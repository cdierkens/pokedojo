import { render, screen } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { describe, expect, it } from "vitest";

import CardSearchRoute from "~/routes/toolbelt.card-search";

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

describe("card search layout", () => {
  it("aligns the Filters button with the Ruleset select", async () => {
    const Stub = createRoutesStub([
      {
        Component: CardSearchRoute,
        HydrateFallback: () => null,
        loader: () => EMPTY_SEARCH,
        path: "/toolbelt/card-search",
      },
    ]);

    render(<Stub initialEntries={["/toolbelt/card-search"]} />);

    const filtersButton = await screen.findByRole("button", { name: "Filters" });
    expect(filtersButton.parentElement).toHaveClass("flex", "gap-2", "items-end");
  });
});
