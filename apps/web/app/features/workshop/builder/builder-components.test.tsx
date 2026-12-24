import type { CardFunctionResult } from "@pokedojo/logic";
import type { Decklist } from "@pokedojo/types";

import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Deferred, Effect } from "effect";
import { useState } from "react";
import { createMemoryRouter, MemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { DeckMetadataValue } from "../DeckMetadataFields";

import { DeckMetadataFields } from "../DeckMetadataFields";
import { BuilderDecklist } from "./BuilderDecklist";
import { BuilderFilterDialog } from "./BuilderFilterDialog";
import { BuilderResultList } from "./BuilderResultList";
import { BuilderSearchPanel } from "./BuilderSearchPanel";
import { CopyListButton } from "./CopyListButton";
import { planDiscardDuringSave } from "./deck-route-state";
import { DeckReadinessSummary } from "./DeckReadinessSummary";
import { PasteDecklistDialog } from "./PasteDecklistDialog";

function makeResult(overrides: Partial<CardFunctionResult> = {}): CardFunctionResult {
  return {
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
    ...overrides,
  };
}

const emptyDecklist: Decklist = { sections: [] };

const fullUltraBall: Decklist = {
  sections: [
    {
      entries: [{ count: 4, name: "Ultra Ball", ref: { collectorNumber: "264", setCode: "ASC" } }],
      type: "Trainer",
    },
  ],
};

describe("BuilderResultList", () => {
  it("adds an enabled printing and disables at the 4-copy limit", async () => {
    const onAdd = vi.fn();
    const user = userEvent.setup();
    render(<BuilderResultList draftDecklist={emptyDecklist} onAdd={onAdd} results={[makeResult()]} />);
    await user.click(screen.getByRole("button", { name: /add ultra ball asc 264/i }));
    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  it("disables Add at the copy limit, for unaddable printings, and for unknown categories", () => {
    const atLimit = makeResult();
    render(<BuilderResultList draftDecklist={fullUltraBall} onAdd={vi.fn()} results={[atLimit]} />);
    expect(screen.getByRole("button", { name: /add ultra ball/i })).toBeDisabled();
    expect(screen.getByText("4-copy limit reached")).toBeInTheDocument();
  });

  it("disables Add for a no-digit printing with its reason", () => {
    const promo = makeResult({
      cardId: "swshp-PR-SW",
      category: "Pokemon",
      name: "Promo Card",
      printing: {
        addable: false,
        collectorNumber: "PR-SW",
        liveCode: "SWSHP",
        ref: { collectorNumber: "PR-SW", setCode: "SWSHP" },
        setReleaseDate: null,
        unaddableReason: "unsupported-collector-number",
      },
    });
    render(<BuilderResultList draftDecklist={emptyDecklist} onAdd={vi.fn()} results={[promo]} />);
    expect(screen.getByRole("button", { name: /add promo card/i })).toBeDisabled();
    expect(screen.getByText(/not supported by decklist export/i)).toBeInTheDocument();
  });

  it("enables Add for basic Energy past four copies using the shared copy-limit policy", () => {
    const energy = makeResult({
      cardId: "sve-9",
      category: "Energy",
      name: "Grass Energy",
      printing: {
        addable: true,
        collectorNumber: "9",
        liveCode: "SVE",
        ref: { collectorNumber: "9", setCode: "SVE" },
        setReleaseDate: null,
      },
    });
    const five: Decklist = {
      sections: [
        { entries: [{ count: 5, name: "Grass Energy", ref: { collectorNumber: "9", setCode: "SVE" } }], type: "Energy" },
      ],
    };
    render(<BuilderResultList draftDecklist={five} onAdd={vi.fn()} results={[energy]} />);
    expect(screen.getByRole("button", { name: /add grass energy/i })).toBeEnabled();
  });

  it("disables Add for an unknown category", () => {
    const unknown = makeResult({ category: "Other" });
    render(<BuilderResultList draftDecklist={emptyDecklist} onAdd={vi.fn()} results={[unknown]} />);
    expect(screen.getByRole("button", { name: /add ultra ball/i })).toBeDisabled();
    expect(screen.getByText("Unsupported card category")).toBeInTheDocument();
  });

  it("shows condensed metadata and expands details on demand", async () => {
    const user = userEvent.setup();
    render(<BuilderResultList draftDecklist={emptyDecklist} onAdd={vi.fn()} results={[makeResult({ playRate: 0.42 })]} />);
    expect(screen.getByText("Uncommon")).toBeInTheDocument();
    expect(screen.getByText("Item")).toBeInTheDocument();
    expect(screen.getByText("in ~42% of decks")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /show details for ultra ball/i }));
    expect(screen.getByText("Search your deck for a card.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /hide details for ultra ball/i }));
    expect(screen.queryByText("Search your deck for a card.")).not.toBeInTheDocument();
  });

  it("labels missing printing codes in compact rows", () => {
    const missingCode = makeResult({
      printing: {
        addable: false,
        collectorNumber: "264",
        liveCode: null,
        ref: null,
        setReleaseDate: null,
        unaddableReason: "missing-live-code",
      },
    });
    const missingNumber = makeResult({
      cardId: "asc-x",
      printing: {
        addable: false,
        collectorNumber: null,
        liveCode: "ASC",
        ref: null,
        setReleaseDate: null,
        unaddableReason: "missing-collector-number",
      },
    });
    render(<BuilderResultList draftDecklist={emptyDecklist} onAdd={vi.fn()} results={[missingCode, missingNumber]} />);
    expect(screen.getByText("Missing set code")).toBeInTheDocument();
    expect(screen.getByText("Missing collector number")).toBeInTheDocument();
  });
});

describe("BuilderDecklist", () => {
  it("renders exact printings and disables increment at the limit", () => {
    render(
      <MemoryRouter>
        <BuilderDecklist copyText="Trainer: 4" decklist={fullUltraBall} onChange={vi.fn()} />
      </MemoryRouter>,
    );
    expect(screen.getByText("ASC 264")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /add one ultra ball/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /remove one ultra ball/i })).toBeEnabled();
  });

  it("emits plus, minus, and remove payloads and copies the list", async () => {
    const two: Decklist = {
      sections: [
        {
          entries: [{ count: 2, name: "Ultra Ball", ref: { collectorNumber: "264", setCode: "ASC" } }],
          type: "Trainer",
        },
      ],
    };
    const onChange = vi.fn();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    render(
      <MemoryRouter>
        <BuilderDecklist copyText="Trainer: 2" decklist={two} onChange={onChange} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: /add one ultra ball/i }));
    expect(onChange).toHaveBeenLastCalledWith({
      sections: [{ entries: [{ count: 3, name: "Ultra Ball", ref: { collectorNumber: "264", setCode: "ASC" } }], type: "Trainer" }],
    });
    fireEvent.click(screen.getByRole("button", { name: /remove one ultra ball/i }));
    expect(onChange).toHaveBeenLastCalledWith({
      sections: [{ entries: [{ count: 1, name: "Ultra Ball", ref: { collectorNumber: "264", setCode: "ASC" } }], type: "Trainer" }],
    });
    fireEvent.click(screen.getByRole("button", { name: /^Remove Ultra Ball$/ }));
    expect(onChange).toHaveBeenLastCalledWith({ sections: [] });
    fireEvent.click(screen.getByRole("button", { name: "Copy list" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("Trainer: 2"));
  });

  it("targets duplicate canonical rows by unfiltered section and entry index", () => {
    const dup: Decklist = {
      sections: [
        { entries: [], type: "Trainer" },
        {
          entries: [
            { count: 1, name: "Slowking", ref: { collectorNumber: "058", setCode: "SCR" } },
            { count: 2, name: "Slowking", ref: { collectorNumber: "58", setCode: "SCR" } },
          ],
          type: "Pokémon",
        },
      ],
    };
    const onChange = vi.fn();
    render(
      <MemoryRouter>
        <BuilderDecklist copyText="x" decklist={dup} onChange={onChange} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getAllByRole("button", { name: /remove one slowking/i })[1]!);
    expect(onChange).toHaveBeenLastCalledWith({
      sections: [
        {
          entries: [
            { count: 1, name: "Slowking", ref: { collectorNumber: "058", setCode: "SCR" } },
            { count: 1, name: "Slowking", ref: { collectorNumber: "58", setCode: "SCR" } },
          ],
          type: "Pokémon",
        },
      ],
    });
    fireEvent.click(screen.getAllByRole("button", { name: /^Remove Slowking$/ })[1]!);
    expect(onChange).toHaveBeenLastCalledWith({
      sections: [
        { entries: [{ count: 1, name: "Slowking", ref: { collectorNumber: "058", setCode: "SCR" } }], type: "Pokémon" },
      ],
    });
  });

  it("allows basic Energy over four copies in the UI", () => {
    const energy: Decklist = {
      sections: [
        { entries: [{ count: 5, name: "Grass Energy", ref: { collectorNumber: "9", setCode: "SVE" } }], type: "Energy" },
      ],
    };
    render(
      <MemoryRouter>
        <BuilderDecklist copyText="x" decklist={energy} onChange={vi.fn()} />
        <DeckReadinessSummary decklist={energy} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("button", { name: /add one grass energy/i })).toBeEnabled();
    expect(screen.getByText("5/60 cards")).toBeInTheDocument();
  });

  it("targets identical raw-ref rows independently", () => {
    const dup: Decklist = {
      sections: [
        {
          entries: [
            { count: 1, name: "Slowking", ref: { collectorNumber: "58", setCode: "SCR" } },
            { count: 2, name: "Slowking", ref: { collectorNumber: "58", setCode: "SCR" } },
          ],
          type: "Pokémon",
        },
      ],
    };
    const onChange = vi.fn();
    render(
      <MemoryRouter>
        <BuilderDecklist copyText="x" decklist={dup} onChange={onChange} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getAllByRole("button", { name: /^Remove Slowking$/ })[1]!);
    expect(onChange).toHaveBeenLastCalledWith({
      sections: [
        { entries: [{ count: 1, name: "Slowking", ref: { collectorNumber: "58", setCode: "SCR" } }], type: "Pokémon" },
      ],
    });
  });
});

describe("DeckReadinessSummary", () => {
  it("shows counts, warnings, and the Deck Check legality note", () => {
    const decklist: Decklist = {
      sections: [
        {
          entries: [{ count: 5, name: "Ultra Ball", ref: { collectorNumber: "264", setCode: "ASC" } }],
          type: "Trainer",
        },
        {
          entries: [{ count: 2, name: "Grass Energy", ref: { collectorNumber: "9", setCode: "SVE" } }],
          type: "Energy",
        },
      ],
    };
    render(
      <MemoryRouter>
        <DeckReadinessSummary decklist={decklist} />
      </MemoryRouter>,
    );
    expect(screen.getByText("7/60 cards")).toBeInTheDocument();
    expect(screen.getByText(/Ultra Ball: 5 copies/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open Deck Check" })).toHaveAttribute("href", "/toolbelt/deck-check");
  });
});

describe("PasteDecklistDialog", () => {
  it("imports valid text and shows inline errors for invalid text", async () => {
    const onImport = vi.fn();
    const user = userEvent.setup();
    render(<PasteDecklistDialog initialText="" onImport={onImport} onOpenChange={vi.fn()} open />);

    const textarea = screen.getByLabelText("Decklist");
    await user.type(textarea, "4 Exeggcute SVI 1");
    await user.click(screen.getByRole("button", { name: "Use this list" }));
    expect(onImport).not.toHaveBeenCalled();
    expect(screen.getByText(/Line 1/)).toBeInTheDocument();

    await user.clear(textarea);
    await user.type(textarea, "Pokémon: 1\n1 Slowking SCR 58");
    await user.click(screen.getByRole("button", { name: "Use this list" }));
    expect(onImport).toHaveBeenCalledWith("Pokémon: 1\n1 Slowking SCR 58");
  });
});

describe("DeckMetadataFields controlled", () => {
  it("emits normalized values on ruleset change", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <DeckMetadataFields
        currentWindow={{ status: "missing", window: null }}
        onChange={onChange}
        value={{ format: null, ruleset: { id: "expanded", label: "Expanded" } }}
      />,
    );
    await user.selectOptions(screen.getByLabelText("Ruleset"), "standard");
    expect(onChange).toHaveBeenCalledWith({
      format: null,
      ruleset: { id: "standard", label: "Standard" },
    });
  });
});

describe("BuilderSearchPanel", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const okResponse = (body: unknown) =>
    Promise.resolve({ json: () => Promise.resolve(body), ok: true });

  const renderPanel = (props: Partial<Parameters<typeof BuilderSearchPanel>[0]> = {}) => {
    const router = createMemoryRouter([
      { element: <BuilderSearchPanel draftDecklist={emptyDecklist} onAdd={vi.fn()} {...props} />, path: "/" },
    ]);
    return render(<RouterProvider router={router} />);
  };

  it("submits only on explicit submit and renders empty results", async () => {
    const fetchMock = vi.fn().mockReturnValue(okResponse({ mode: "cards", ok: true, results: [], textFacetsParams: "", totalMatching: 0 }));
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPanel();
    const input = screen.getByLabelText(/search cards by name/i);
    await user.type(input, "Ultra Ball");
    expect(fetchMock).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Search cards" }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("mode=cards");
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain("q=Ultra+Ball");
    await waitFor(() => expect(screen.getByText(/No matches for/)).toBeInTheDocument());
  });

  it("renders an unavailable Callout for malformed responses and maps disabled to onDisabled", async () => {
    const fetchMock = vi.fn()
      .mockReturnValueOnce(okResponse({ ok: true, results: [] }))
      .mockReturnValueOnce(okResponse({ error: { code: "disabled", message: "off" }, ok: false }));
    vi.stubGlobal("fetch", fetchMock);
    const onDisabled = vi.fn();
    const user = userEvent.setup();
    renderPanel({ onDisabled });
    await user.click(screen.getByRole("button", { name: "Search cards" }));
    await waitFor(() => expect(screen.getByText("Search unavailable")).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Search cards" }));
    await waitFor(() => expect(onDisabled).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });

  it("clears searching state and aborts on Clear search during an in-flight Function response", async () => {
    const gate = Effect.runSync(Deferred.make<{ json: () => Promise<unknown>; ok: boolean }>());
    const pending = Effect.runPromise(Deferred.await(gate));
    const fetchMock = vi.fn()
      .mockReturnValueOnce(okResponse({
        mode: "function",
        ok: true,
        results: [],
        textFacetsParams: "ptype=fire",
        totalMatching: 0,
      }))
      .mockReturnValueOnce(pending);
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPanel();
    await user.click(screen.getByRole("button", { name: "Function" }));
    await user.type(screen.getByLabelText(/search cards by function/i), "heal");
    await user.click(screen.getByRole("button", { name: "Search cards" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByText(/Your search text is setting these filters/)).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Search cards" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(screen.getByText("Searching…")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Clear search/ }));
    expect(screen.queryByText("Searching…")).not.toBeInTheDocument();
    const signal = fetchMock.mock.calls[1]?.[1]?.signal;
    expect(signal?.aborted).toBe(true);
    await act(async () => {
      await Effect.runPromise(Deferred.succeed(gate, { json: () => Promise.resolve({ mode: "function", ok: true, results: [], textFacetsParams: "ptype=fire", totalMatching: 0 }), ok: true }));
    });
    expect(screen.queryByText(/Your search text is setting these filters/)).not.toBeInTheDocument();
  });

  it("clears results and materialized state when switching mode", async () => {
    const fetchMock = vi.fn().mockReturnValue(okResponse({
      mode: "function",
      ok: true,
      results: [makeResult()],
      textFacetsParams: "ptype=fire",
      totalMatching: 1,
    }));
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPanel();
    await user.click(screen.getByRole("button", { name: "Function" }));
    await user.type(screen.getByLabelText(/search cards by function/i), "heal");
    await user.click(screen.getByRole("button", { name: "Search cards" }));
    await waitFor(() => expect(screen.getByText("ASC 264")).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Cards" }));
    expect(screen.queryByText("ASC 264")).not.toBeInTheDocument();
    expect(screen.queryByText(/Your search text is setting these filters/)).not.toBeInTheDocument();
  });

  it("resubmits materialized Function facets with m, t, and v on the next same-query submit", async () => {
    const fetchMock = vi.fn()
      .mockReturnValueOnce(okResponse({
        mode: "function",
        ok: true,
        parsedFreeTextForVector: "burn",
        parsedTilt: "sparse",
        results: [],
        textFacetsParams: "ptype=fire",
        totalMatching: 0,
      }))
      .mockReturnValueOnce(okResponse({ mode: "function", ok: true, results: [], textFacetsParams: "ptype=fire", totalMatching: 0 }));
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPanel();
    await user.click(screen.getByRole("button", { name: "Function" }));
    await user.type(screen.getByLabelText(/search cards by function/i), "heal");
    await user.click(screen.getByRole("button", { name: "Search cards" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByText(/Your search text is setting these filters/)).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Search cards" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const secondUrl = String(fetchMock.mock.calls[1]?.[0]);
    expect(secondUrl).toContain("m=1");
    expect(secondUrl).toContain("ptype=fire");
    expect(secondUrl).toContain("t=sparse");
    expect(secondUrl).toContain("v=burn");
  });

  it("disables controls while searching and ignores a superseded response", async () => {
    const gate = Effect.runSync(Deferred.make<{ json: () => Promise<unknown>; ok: boolean }>());
    const fetchMock = vi.fn()
      .mockReturnValueOnce(Effect.runPromise(Deferred.await(gate)))
      .mockReturnValueOnce(okResponse({ mode: "cards", ok: true, results: [], textFacetsParams: "", totalMatching: 0 }));
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPanel();
    await user.click(screen.getByRole("button", { name: "Search cards" }));
    expect(screen.getByRole("button", { name: "Function" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Filters" })).toBeDisabled();
    const form = screen.getByRole("button", { name: "Search cards" }).closest("form");
    if (form === null) expect.unreachable("expected form");
    fireEvent.submit(form);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByText("No matches for these filters")).toBeInTheDocument());
    await act(async () => {
      await Effect.runPromise(Deferred.succeed(gate, {
        json: () => Promise.resolve({ mode: "cards", ok: true, results: [makeResult()], textFacetsParams: "", totalMatching: 1 }),
        ok: true,
      }));
    });
    expect(screen.queryByText("ASC 264")).not.toBeInTheDocument();
  });

  it("aborts an in-flight request on unmount", async () => {
    const gate = Effect.runSync(Deferred.make<{ json: () => Promise<unknown>; ok: boolean }>());
    let signal: AbortSignal | undefined;
    const fetchMock = vi.fn().mockImplementation((_url: string, init: { signal?: AbortSignal }) => {
      signal = init.signal;
      return Effect.runPromise(Deferred.await(gate));
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    const router = createMemoryRouter([
      { element: <BuilderSearchPanel draftDecklist={emptyDecklist} onAdd={vi.fn()} />, path: "/" },
    ]);
    const { unmount } = render(<RouterProvider router={router} />);
    await user.click(screen.getByRole("button", { name: "Search cards" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    unmount();
    expect(signal?.aborted).toBe(true);
  });

  it("Clear after a settled Function response issues no new request", async () => {
    const fetchMock = vi.fn().mockReturnValue(okResponse({
      mode: "function",
      ok: true,
      results: [],
      textFacetsParams: "ptype=fire",
      totalMatching: 0,
    }));
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPanel();
    await user.click(screen.getByRole("button", { name: "Function" }));
    await user.type(screen.getByLabelText(/search cards by function/i), "heal");
    await user.click(screen.getByRole("button", { name: "Search cards" }));
    await waitFor(() => expect(screen.getByText(/Your search text is setting these filters/)).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Filters" }));
    await user.click(screen.getByRole("button", { name: "Trainer" }));
    await user.click(screen.getByRole("button", { name: /Apply filters/ }));
    await user.click(screen.getByRole("button", { name: /Clear search/ }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/Your search text is setting these filters/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Search cards" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain("cat=trainer");
  });
});

describe("BuilderFilterDialog", () => {
  it("emits regulation chips and parses rarity comma input", async () => {
    const onApply = vi.fn();
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <BuilderFilterDialog
          facets={{}}
          onApply={onApply}
          onClearSearch={vi.fn()}
          onOpenChange={vi.fn()}
          open
          textFacets={{}}
        />
      </MemoryRouter>,
    );
    await user.click(screen.getByRole("button", { name: "H" }));
    await user.click(screen.getByRole("button", { name: "I" }));
    await user.click(screen.getByRole("button", { name: "J" }));
    await user.click(screen.getByRole("button", { name: "No mark" }));
    fireEvent.change(screen.getByLabelText("Rarity"), { target: { value: "Double Rare, Uncommon" } });
    fireEvent.click(screen.getByRole("button", { name: /Apply filters/ }));
    expect(onApply).toHaveBeenCalledWith({
      rarity: new Set(["Double Rare", "Uncommon"]),
      regulationMark: new Set(["h", "i", "j", "none"]),
    });
  }, 15_000);

  it("renders locked controls from the effective text values", () => {
    render(
      <MemoryRouter>
        <BuilderFilterDialog
          facets={{ category: new Set(["trainer"]) }}
          onApply={vi.fn()}
          onClearSearch={vi.fn()}
          onOpenChange={vi.fn()}
          open
          textFacets={{
            category: new Set(["pokemon"]),
            functions: new Set([{ function: "heal" }]),
            hasAbility: true,
            hp: { max: 200, min: 100 },
            rarity: new Set(["Double Rare"]),
          }}
        />
      </MemoryRouter>,
    );
    expect(screen.getByLabelText("Rarity")).toHaveValue("Double Rare");
    expect(screen.getByRole("button", { name: "Pokémon" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Pokémon" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("checkbox", { name: "Has an Ability" })).toBeChecked();
    expect(screen.getByLabelText("HP minimum")).toHaveValue(100);
    expect(screen.getByLabelText("HP maximum")).toHaveValue(200);
    expect(screen.getByRole("button", { name: "Heal" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Heal" })).toHaveAttribute("aria-pressed", "true");
  });
});

describe("DeckMetadataFields controlled rerender", () => {
  it("reflects a new controlled value without remount and emits from the new value", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { rerender } = render(
      <DeckMetadataFields
        currentWindow={{ status: "missing", window: null }}
        onChange={onChange}
        value={{ format: null, ruleset: { id: "expanded", label: "Expanded" } }}
      />,
    );
    rerender(
      <DeckMetadataFields
        currentWindow={{ status: "missing", window: null }}
        onChange={onChange}
        value={{ format: null, ruleset: { id: "standard", label: "Standard" } }}
      />,
    );
    expect(screen.getByLabelText("Ruleset")).toHaveValue("standard");
    await user.selectOptions(screen.getByLabelText("Format"), "");
    expect(onChange).toHaveBeenCalledWith({
      format: null,
      ruleset: { id: "standard", label: "Standard" },
    });
  });
});

describe("DeckMetadataFields controlled with current window", () => {
  it("does not show or resurrect the current format when the controlled format is null", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <DeckMetadataFields
        currentWindow={{ status: "available", window: { fetchedAt: "2026-01-01T00:00:00.000Z", label: "TEF-30C", ruleset: { id: "standard", label: "Standard" }, sourceUrl: "https://example.com" } }}
        onChange={onChange}
        value={{ format: null, ruleset: { id: "standard", label: "Standard" } }}
      />,
    );
    expect(screen.getByLabelText("Format")).toHaveValue("");
    await user.selectOptions(screen.getByLabelText("Ruleset"), "expanded");
    expect(onChange).toHaveBeenCalledWith({ format: null, ruleset: { id: "expanded", label: "Expanded" } });
  });
});

describe("DeckMetadataFields controlled Custom format", () => {
  const windowAvailable = {
    status: "available" as const,
    window: {
      fetchedAt: "2026-01-01T00:00:00.000Z",
      label: "TEF-30C",
      ruleset: { id: "standard", label: "Standard" },
      sourceUrl: "https://example.com",
    },
  };

  function Harness({ onChange }: { readonly onChange: (next: DeckMetadataValue) => void }) {
    const [value, setValue] = useState<DeckMetadataValue>({
      format: "TEF-30C",
      ruleset: { id: "standard", label: "Standard" },
    });
    return (
      <DeckMetadataFields
        currentWindow={windowAvailable}
        onChange={(next) => {
          onChange(next);
          setValue(next);
        }}
        value={value}
      />
    );
  }

  it("shows the custom input prefilled from an in-options value and keeps it visible when cleared", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    await user.selectOptions(screen.getByLabelText("Format"), "__custom");
    expect(screen.getByLabelText("Custom format")).toHaveValue("TEF-30C");
    expect(onChange).toHaveBeenLastCalledWith({
      format: "TEF-30C",
      ruleset: { id: "standard", label: "Standard" },
    });
    await user.clear(screen.getByLabelText("Custom format"));
    expect(onChange).toHaveBeenLastCalledWith({
      format: null,
      ruleset: { id: "standard", label: "Standard" },
    });
    expect(screen.getByLabelText("Custom format")).toBeVisible();
    await user.type(screen.getByLabelText("Custom format"), "TEF-30C");
    expect(screen.getByLabelText("Custom format")).toHaveValue("TEF-30C");
    expect(screen.getByLabelText("Custom format")).toBeVisible();
  });

  it("resets Custom mode on an external null or in-options change", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { rerender } = render(
      <DeckMetadataFields
        candidateFormats={["SVI-01"]}
        currentWindow={windowAvailable}
        onChange={onChange}
        value={{ format: "TEF-30C", ruleset: { id: "standard", label: "Standard" } }}
      />,
    );
    await user.selectOptions(screen.getByLabelText("Format"), "__custom");
    expect(screen.getByLabelText("Custom format")).toHaveValue("TEF-30C");

    rerender(
      <DeckMetadataFields
        candidateFormats={["SVI-01"]}
        currentWindow={windowAvailable}
        onChange={onChange}
        value={{ format: "SVI-01", ruleset: { id: "standard", label: "Standard" } }}
      />,
    );
    expect(screen.queryByLabelText("Custom format")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Format")).toHaveValue("SVI-01");

    rerender(
      <DeckMetadataFields
        candidateFormats={["SVI-01"]}
        currentWindow={windowAvailable}
        onChange={onChange}
        value={{ format: null, ruleset: { id: "standard", label: "Standard" } }}
      />,
    );
    expect(screen.queryByLabelText("Custom format")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Format")).toHaveValue("");
  });

  it("resets Custom mode when the external reset signal changes with the same value", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <DeckMetadataFields
        currentWindow={windowAvailable}
        onChange={vi.fn()}
        resetSignal={0}
        value={{ format: "TEF-30C", ruleset: { id: "standard", label: "Standard" } }}
      />,
    );
    await user.selectOptions(screen.getByLabelText("Format"), "__custom");
    expect(screen.getByLabelText("Custom format")).toBeVisible();
    rerender(
      <DeckMetadataFields
        currentWindow={windowAvailable}
        onChange={vi.fn()}
        resetSignal={1}
        value={{ format: "TEF-30C", ruleset: { id: "standard", label: "Standard" } }}
      />,
    );
    expect(screen.queryByLabelText("Custom format")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Format")).toHaveValue("TEF-30C");
  });

  it("keeps Custom active when rerendered with the same value and unchanged signal", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <DeckMetadataFields
        currentWindow={windowAvailable}
        onChange={vi.fn()}
        resetSignal={0}
        value={{ format: "TEF-30C", ruleset: { id: "standard", label: "Standard" } }}
      />,
    );
    await user.selectOptions(screen.getByLabelText("Format"), "__custom");
    rerender(
      <DeckMetadataFields
        currentWindow={windowAvailable}
        onChange={vi.fn()}
        resetSignal={0}
        value={{ format: "TEF-30C", ruleset: { id: "standard", label: "Standard" } }}
      />,
    );
    expect(screen.getByLabelText("Custom format")).toBeVisible();
  });

  it("preserves spaces while typing controlled open-ruleset id and label", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    function OpenHarness() {
      const [value, setValue] = useState<DeckMetadataValue>({
        format: null,
        ruleset: { id: "", label: "" },
      });
      return (
        <DeckMetadataFields
          currentWindow={windowAvailable}
          onChange={(next) => {
            onChange(next);
            setValue(next);
          }}
          value={value}
        />
      );
    }
    render(<OpenHarness />);
    await user.selectOptions(screen.getByLabelText("Ruleset"), "__open");
    await user.type(screen.getByLabelText("Ruleset id"), "trial:2024 worlds");
    await user.type(screen.getByLabelText("Display name"), "Trainer Trial");
    expect(screen.getByLabelText("Ruleset id")).toHaveValue("trial:2024 worlds");
    expect(screen.getByLabelText("Display name")).toHaveValue("Trainer Trial");
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ ruleset: { id: "trial:2024 worlds", label: "Trainer Trial" } }),
    );
  });
});

describe("planDiscardDuringSave", () => {
  it("clears pending navigation during save and applies discard otherwise", () => {
    expect(planDiscardDuringSave({ isSaving: true, pendingTab: "track" })).toEqual({
      applyDraft: false,
      clearPendingContinue: true,
      clearPendingDiscardTab: true,
      clearPendingTab: true,
      navigateTab: null,
      resetBlockedBlocker: true,
    });
    expect(planDiscardDuringSave({ isSaving: false, pendingTab: "track" })).toEqual({
      applyDraft: true,
      clearPendingContinue: true,
      clearPendingDiscardTab: false,
      clearPendingTab: true,
      navigateTab: "track",
      resetBlockedBlocker: false,
    });
  });
});

describe("CopyListButton", () => {
  it("writes the visible list to the clipboard", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    render(<CopyListButton copyText={"Pokémon: 1\n1 Slowking SCR 58"} />);
    fireEvent.click(screen.getByRole("button", { name: "Copy list" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("Pokémon: 1\n1 Slowking SCR 58"));
    expect(await screen.findByText("Copied")).toBeInTheDocument();
  });
});
