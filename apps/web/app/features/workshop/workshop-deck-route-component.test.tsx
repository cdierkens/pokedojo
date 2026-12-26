import type { Deck, DeckVersion } from "@pokedojo/types";

import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Deferred, Effect } from "effect";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./builder/card-names", () => ({
  loadBuilderCardNames: vi.fn().mockResolvedValue(["Ultra Ball"]),
}));

vi.mock("~/features/workshop/useWorkspaceSession", () => ({
  useWorkspaceSession: () => "ready",
}));

vi.mock("~/lib/notify", () => ({
  useNotify: () => vi.fn(),
}));

vi.mock("~/lib/feature-flags.server", () => ({
  isEnabled: async () => true,
}));

const { default: DeckDetailRoute } = await import("~/routes/toolbelt.workshop.$deckId._index");

const DECK: Deck = {
  archetype: null,
  createdAt: 1,
  currentVersionId: "v1",
  format: null,
  id: "deck-1",
  name: "Route Harness",
  notes: "",
  parentDeckId: null,
  ruleset: { id: "standard", label: "Standard" },
  updatedAt: 1,
};

const VERSION: DeckVersion = {
  changeNote: null,
  createdAt: 1,
  deckId: "deck-1",
  decklist: {
    sections: [
      {
        entries: [{ count: 1, name: "Slowking", ref: { collectorNumber: "58", setCode: "SCR" } }],
        type: "Pokémon",
      },
    ],
  },
  id: "v1",
};

const LOADER_DATA = {
  baselines: [],
  candidateFormats: [],
  cardSearchEnabled: true,
  currentFormatWindow: { status: "missing" as const, window: null },
  detail: { allDecks: [DECK], currentVersion: VERSION, deck: DECK, games: [] },
  profiles: [],
  sessionUid: "uid-test",
};

function renderRoute(action: () => Promise<{ ok: true; value: Deck }> = async () => ({ ok: true, value: DECK })) {
  const router = createMemoryRouter(
    [
      {
        action,
        element: <DeckDetailRoute />,
        loader: () => LOADER_DATA,
        path: "/toolbelt/workshop/:deckId",
      },
      { element: <div>Workshop home</div>, path: "/toolbelt/workshop" },
    ],
    { initialEntries: ["/toolbelt/workshop/deck-1"] },
  );
  return { router, ...render(<RouterProvider router={router} />) };
}

describe("deck route component harness", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete window.umami;
  });

  it("tracks builder-card-add outcomes without card names", async () => {
    const track = vi.fn();
    window.umami = { track };
    const result = {
      card: {
        abilities: null,
        attacks: null,
        effect: "Search your deck for a card.",
        energyType: null,
        evolveFrom: null,
        hp: null,
        image: null,
        localId: "264",
        name: "Ultra Ball",
        rarity: "Uncommon",
        regulationMark: "I",
        resistances: null,
        retreat: null,
        setId: "asc",
        setName: "Ascended Heroes",
        stage: null,
        subtypes: null,
        suffix: null,
        trainerType: "Item",
        types: null,
        weaknesses: null,
      },
      cardId: "asc-264",
      category: "Trainer",
      matchedArchetypes: [],
      matchedEntries: [],
      name: "Ultra Ball",
      playRate: 0,
      printing: {
        addable: true,
        collectorNumber: "264",
        liveCode: "ASC",
        ref: { collectorNumber: "264", setCode: "ASC" },
        setReleaseDate: "2026-01-30",
      },
      regulationMark: "I",
      score: 0,
      setName: "Ascended Heroes",
      stage: null,
      types: null,
    };
    const fetchMock = vi.fn().mockResolvedValue({
      json: () => Promise.resolve({
        didYouMean: [],
        matchKind: "literal",
        mode: "cards",
        ok: true,
        results: [result],
        textFacetsParams: "",
        totalMatching: 1,
      }),
      ok: true,
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderRoute();
    expect(await screen.findByLabelText("Deck name")).toHaveValue("Route Harness");
    await user.click(screen.getByRole("button", { name: "Search cards" }));
    const add = await screen.findByRole("button", { name: /add ultra ball asc 264/i });
    await user.click(add);
    await waitFor(() => expect(track).toHaveBeenCalledWith("builder-card-add", { outcome: "added" }));
    await user.click(add);
    await waitFor(() => expect(track).toHaveBeenCalledWith("builder-card-add", { outcome: "incremented" }));
    const payloads = track.mock.calls
      .filter(([event]) => event === "builder-card-add")
      .map(([, data]) => data);
    expect(payloads).toEqual([{ outcome: "added" }, { outcome: "incremented" }]);
    expect(JSON.stringify(payloads)).not.toContain("Ultra Ball");
  });

  it("puts the decklist before search in a two-column sticky grid and opens paste from the header", async () => {
    const user = userEvent.setup();
    renderRoute();
    const decklistHeading = await screen.findByRole("heading", { name: "Decklist" });
    const searchInput = screen.getByLabelText("Search cards by name, set, or number");
    expect(
      decklistHeading.compareDocumentPosition(searchInput) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    const decklistColumn = screen.getByTestId("builder-decklist-column");
    const grid = decklistColumn.closest(".grid");
    expect(grid).not.toBeNull();
    expect(grid).toHaveClass("grid", "gap-6", "lg:grid-cols-2");
    expect(grid).not.toHaveClass("lg:grid-cols-[minmax(0,1fr)_27rem]");
    expect(decklistColumn).toHaveClass(
      "hidden",
      "overflow-y-auto",
      "lg:sticky",
      "lg:top-20",
      "lg:z-10",
      "lg:block",
      "lg:max-h-[calc(100vh-6rem)]",
      "lg:self-start",
    );
    expect(screen.getByTestId("builder-search-column")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Paste TCG Live list" })).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Paste TCG Live list" }));
    expect(await screen.findByLabelText("Decklist")).toBeInTheDocument();
  });

  it("closes the mobile decklist dialog before opening paste with one mounted decklist", async () => {
    const user = userEvent.setup();
    renderRoute();
    expect(await screen.findByLabelText("Deck name")).toHaveValue("Route Harness");
    await user.click(screen.getByRole("button", { name: "View deck" }));
    const dialog = await screen.findByRole("dialog", { name: "Decklist" });
    expect(within(dialog).getAllByRole("heading", { name: "Decklist" })).toHaveLength(2);
    expect(within(dialog).getByRole("button", { name: "Copy list" })).toBeEnabled();
    expect(within(dialog).getByRole("button", { name: "Paste TCG Live list" })).toBeEnabled();
    expect(screen.queryByTestId("builder-decklist-column")).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Paste TCG Live list" })).toHaveLength(1);
    await user.click(within(dialog).getByRole("button", { name: "Paste TCG Live list" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Decklist" })).not.toBeInTheDocument());
    expect(screen.getByLabelText("Decklist")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Use this list" })).toBeInTheDocument();
  });

  it("renders the saved deck builder and preserves edits when search is disabled", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      json: () => Promise.resolve({ error: { code: "disabled", message: "off" }, ok: false }),
      ok: true,
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderRoute();
    expect(await screen.findByLabelText("Deck name")).toHaveValue("Route Harness");
    // Replace the builder draft before disabling search so the fallback must serialize the live draft.
    await user.click(screen.getByRole("button", { name: "Paste TCG Live list" }));
    await user.clear(screen.getByLabelText("Decklist"));
    await user.type(screen.getByLabelText("Decklist"), "Pokémon: 1\n1 Pidgeot SCR 1");
    await user.click(screen.getByRole("button", { name: "Use this list" }));
    await user.click(screen.getByRole("button", { name: "Search cards" }));
    await waitFor(() => expect(screen.getByText(/Card search is unavailable right now/)).toBeInTheDocument());
    expect(screen.getByLabelText(/Decklist/)).toHaveValue("Pokémon: 1\n1 Pidgeot SCR 1\n\nTotal Cards: 1");
  });

  it("opens the unsaved guard when a dirty builder tab is changed and cancels cleanly", async () => {
    const user = userEvent.setup();
    renderRoute();
    const name = await screen.findByLabelText("Deck name");
    await user.clear(name);
    await user.type(name, "Edited");
    await user.click(screen.getByRole("tab", { name: "Track" }));
    expect(await screen.findByRole("heading", { name: "Unsaved changes" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("heading", { name: "Unsaved changes" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Deck name")).toHaveValue("Edited");
  });

  it("disables Discard during save and Cancel prevents navigation after save resolves", async () => {
    const gate = Effect.runSync(Deferred.make<{ ok: true; value: Deck }>());
    const action = () => Effect.runPromise(Deferred.await(gate));
    const user = userEvent.setup();
    const { router } = renderRoute(action);
    const name = await screen.findByLabelText("Deck name");
    await user.clear(name);
    await user.type(name, "Pending save");
    await user.click(screen.getByRole("tab", { name: "Track" }));
    await user.click(await screen.findByRole("button", { name: "Save and continue" }));
    expect(screen.getByRole("button", { name: "Discard and continue" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await Effect.runPromise(Deferred.succeed(gate, { ok: true as const, value: DECK }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Save deck" })).not.toBeDisabled());
    expect(router.state.location.search).not.toContain("tab=track");
  });

  it("proceeds after Discard on a blocked navigation", async () => {
    const user = userEvent.setup();
    renderRoute();
    const name = await screen.findByLabelText("Deck name");
    await user.clear(name);
    await user.type(name, "Blocked");
    await user.click(screen.getByRole("link", { name: /back to workshop/i }));
    await user.click(await screen.findByRole("button", { name: "Discard and continue" }));
    expect(await screen.findByText("Workshop home")).toBeInTheDocument();
  });

  it("confirms paste replacement when only metadata is dirty", async () => {
    const user = userEvent.setup();
    renderRoute();
    const name = await screen.findByLabelText("Deck name");
    await user.clear(name);
    await user.type(name, "Metadata dirty");
    await user.click(screen.getByRole("button", { name: "Paste TCG Live list" }));
    await user.clear(screen.getByLabelText("Decklist"));
    await user.type(screen.getByLabelText("Decklist"), "Pokémon: 1\n1 Pidgeot SCR 1");
    await user.click(screen.getByRole("button", { name: "Use this list" }));
    expect(await screen.findByRole("heading", { name: "Replace current draft?" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByLabelText("Deck name")).toHaveValue("Metadata dirty");
  });

  it("opens the mobile deck sheet with the current deck and wires edits", async () => {
    const user = userEvent.setup();
    renderRoute();
    expect((await screen.findAllByText(/1\/60 cards/)).length).toBeGreaterThan(0);
    await user.click(screen.getByRole("button", { name: "View deck" }));
    const dialog = await screen.findByRole("dialog", { name: "Decklist" });
    expect(within(dialog).getByText("Slowking")).toBeInTheDocument();
    expect(within(dialog).getByText("SCR 58")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Paste TCG Live list" })).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Add one Slowking" }));
    expect((await screen.findAllByText(/2\/60 cards/)).length).toBeGreaterThan(0);
    expect(within(dialog).getByText("2")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog", { name: "Decklist" })).not.toBeInTheDocument();
  });
});
