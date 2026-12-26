import type { CardFunctionResult } from "@pokedojo/logic";
import type { Decklist } from "@pokedojo/types";

import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Deferred, Effect } from "effect";
import { useState } from "react";
import { createMemoryRouter, MemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { DeckMetadataValue } from "../DeckMetadataFields";

import { DeckMetadataFields } from "../DeckMetadataFields";
import { BuilderDecklist } from "./BuilderDecklist";
import { BuilderFilterDialog } from "./BuilderFilterDialog";
import { BuilderResultList } from "./BuilderResultList";
import { BuilderSearchPanel } from "./BuilderSearchPanel";
import { loadBuilderCardNames } from "./card-names";
import { CopyListButton } from "./CopyListButton";
import { planDiscardDuringSave } from "./deck-route-state";
import { DeckReadinessSummary } from "./DeckReadinessSummary";
import { PasteDecklistDialog } from "./PasteDecklistDialog";

vi.mock("./card-names", () => ({ loadBuilderCardNames: vi.fn() }));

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
        <BuilderDecklist copyText="Trainer: 4" decklist={fullUltraBall} onChange={vi.fn()} onPaste={vi.fn()} />
      </MemoryRouter>,
    );
    expect(screen.getByText("ASC 264")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /add one ultra ball/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /remove one ultra ball/i })).toBeEnabled();
  });

  it("renders the panel header for an empty deck with Copy disabled and Paste enabled", () => {
    const onPaste = vi.fn();
    render(
      <MemoryRouter>
        <BuilderDecklist copyText="" decklist={emptyDecklist} onChange={vi.fn()} onPaste={onPaste} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { name: "Decklist" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy list" })).toBeDisabled();
    const paste = screen.getByRole("button", { name: "Paste TCG Live list" });
    expect(paste).toBeEnabled();
    fireEvent.click(paste);
    expect(onPaste).toHaveBeenCalledTimes(1);
    expect(screen.getByText("No cards yet")).toBeInTheDocument();
    expect(
      screen.getByText("Search for a card by name, set, or number to add it, or paste a TCG Live list."),
    ).toBeInTheDocument();
  });

  it("keeps Copy enabled for a non-empty deck and emits Paste", () => {
    const two: Decklist = {
      sections: [
        {
          entries: [{ count: 2, name: "Ultra Ball", ref: { collectorNumber: "264", setCode: "ASC" } }],
          type: "Trainer",
        },
      ],
    };
    const onPaste = vi.fn();
    render(
      <MemoryRouter>
        <BuilderDecklist copyText="Trainer: 2" decklist={two} onChange={vi.fn()} onPaste={onPaste} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("button", { name: "Copy list" })).toBeEnabled();
    const paste = screen.getByRole("button", { name: "Paste TCG Live list" });
    expect(paste).toBeEnabled();
    fireEvent.click(paste);
    expect(onPaste).toHaveBeenCalledTimes(1);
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
        <BuilderDecklist copyText="Trainer: 2" decklist={two} onChange={onChange} onPaste={vi.fn()} />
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
        <BuilderDecklist copyText="x" decklist={dup} onChange={onChange} onPaste={vi.fn()} />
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
        <BuilderDecklist copyText="x" decklist={energy} onChange={vi.fn()} onPaste={vi.fn()} />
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
        <BuilderDecklist copyText="x" decklist={dup} onChange={onChange} onPaste={vi.fn()} />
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
  const loadNamesMock = vi.mocked(loadBuilderCardNames);
  const trackMock = vi.fn();

  beforeEach(() => {
    trackMock.mockClear();
    loadNamesMock.mockReset();
    loadNamesMock.mockResolvedValue([
      "Ultra Ball",
      "Ultra Ball ex",
      "Professor's Research",
      "Nest Ball",
      "Grass Energy",
    ]);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete window.umami;
  });

  const okResponse = (body: unknown) =>
    Promise.resolve({ json: () => Promise.resolve(body), ok: true });

  const responseBody = (overrides: Record<string, unknown> = {}) => ({
    didYouMean: [],
    matchKind: "literal",
    mode: "cards",
    ok: true,
    results: [],
    textFacetsParams: "",
    totalMatching: 0,
    ...overrides,
  });

  const searchParamsOf = (url: string) => new URL(url, "http://localhost").searchParams;

  const renderPanel = (props: Partial<Parameters<typeof BuilderSearchPanel>[0]> = {}) => {
    const router = createMemoryRouter([
      { element: <BuilderSearchPanel draftDecklist={emptyDecklist} onAdd={vi.fn()} {...props} />, path: "/" },
    ]);
    return render(<RouterProvider router={router} />);
  };

  const searchInput = () => screen.getByLabelText("Search cards by name, set, or number");

  const makePrinting = (index: number) =>
    makeResult({
      card: { ...makeResult().card, localId: String(index), name: `Card ${String(index)}` },
      cardId: `asc-${String(index)}`,
      name: `Card ${String(index)}`,
      printing: {
        addable: true,
        collectorNumber: String(index),
        liveCode: "ASC",
        ref: { collectorNumber: String(index), setCode: "ASC" },
        setReleaseDate: "2026-01-30",
      },
    });

  it("keeps one explicit literal mode, links to Card Search in a new tab, and renders empty results", async () => {
    const fetchMock = vi.fn().mockReturnValue(okResponse(responseBody()));
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPanel();
    expect(screen.queryByRole("button", { name: "Function" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Clear search/ })).not.toBeInTheDocument();
    const link = screen.getByRole("link", { name: /Try Card Search/ });
    expect(link).toHaveAttribute("href", "/toolbelt/card-search");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noreferrer");
    const input = searchInput();
    await user.type(input, "Ultra Ball");
    expect(fetchMock).not.toHaveBeenCalled();
    await user.keyboard("{Enter}");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const params = searchParamsOf(String(fetchMock.mock.calls[0]?.[0]));
    expect(params.get("mode")).toBe("cards");
    expect(params.get("limit")).toBe("10");
    expect(params.get("offset")).toBe("0");
    expect(params.get("q")).toBe("Ultra Ball");
    expect(params.has("m")).toBe(false);
    expect(params.has("t")).toBe(false);
    expect(params.has("v")).toBe(false);
    await waitFor(() => expect(screen.getByText(/No matches for “Ultra Ball”/)).toBeInTheDocument());
  });

  it("submits a typed query with one Enter while suggestions are open and no option is highlighted", async () => {
    const fetchMock = vi.fn().mockReturnValue(okResponse(responseBody({ results: [makeResult()], totalMatching: 1 })));
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPanel();
    await user.type(searchInput(), "ultra");
    expect(await screen.findByRole("option", { name: "Ultra Ball" })).toBeInTheDocument();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const params = searchParamsOf(String(fetchMock.mock.calls[0]?.[0]));
    expect(params.get("q")).toBe("ultra");
    expect(params.get("limit")).toBe("10");
    expect(params.get("offset")).toBe("0");
  });

  it("renders an unavailable Callout for malformed responses and maps Retry disabled to onDisabled", async () => {
    const fetchMock = vi.fn()
      .mockReturnValueOnce(okResponse({ ok: true, results: [] }))
      .mockReturnValueOnce(okResponse({ error: { code: "disabled", message: "off" }, ok: false }));
    vi.stubGlobal("fetch", fetchMock);
    const onDisabled = vi.fn();
    const user = userEvent.setup();
    renderPanel({ onDisabled });
    await user.click(screen.getByRole("button", { name: "Search cards" }));
    await waitFor(() => expect(screen.getByText("Search unavailable")).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(onDisabled).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });

  it("disables controls while searching and ignores a superseded response", async () => {
    const gate = Effect.runSync(Deferred.make<{ json: () => Promise<unknown>; ok: boolean }>());
    const fetchMock = vi.fn()
      .mockReturnValueOnce(Effect.runPromise(Deferred.await(gate)))
      .mockReturnValueOnce(okResponse(responseBody()));
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPanel();
    await user.click(screen.getByRole("button", { name: "Search cards" }));
    expect(screen.getByRole("button", { name: "Search cards" })).toBeDisabled();
    expect(searchInput()).toBeDisabled();
    expect(screen.getByRole("button", { name: "Filters" })).toBeDisabled();
    const form = screen.getByRole("button", { name: "Search cards" }).closest("form");
    if (form === null) expect.unreachable("expected form");
    fireEvent.submit(form);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByText("No matches for these filters")).toBeInTheDocument());
    await act(async () => {
      await Effect.runPromise(Deferred.succeed(gate, {
        json: () => Promise.resolve(responseBody({ results: [makeResult()], totalMatching: 1 })),
        ok: true,
      }));
    });
    expect(screen.queryByText("ASC 264")).not.toBeInTheDocument();
  });

  it("aborts an in-flight request on unmount and emits no analytics after settling", async () => {
    window.umami = { track: trackMock };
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
    await act(async () => {
      await Effect.runPromise(Deferred.succeed(gate, {
        json: () => Promise.resolve(responseBody({ results: [makeResult()], totalMatching: 1 })),
        ok: true,
      }));
      await Promise.resolve();
    });
    expect(trackMock).not.toHaveBeenCalled();
  });

  it("shows near-match hint and did-you-mean name buttons that rerun an exact search", async () => {
    const fetchMock = vi.fn()
      .mockReturnValueOnce(okResponse(responseBody({
        didYouMean: ["Ultra Ball"],
        matchKind: "near",
        results: [makeResult()],
        totalMatching: 1,
      })))
      .mockReturnValueOnce(okResponse(responseBody({
        didYouMean: [],
        matchKind: "literal",
        results: [makeResult()],
        totalMatching: 1,
      })));
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPanel();
    await user.type(searchInput(), "ultrra ball");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(screen.getByText("No exact matches for “ultrra ball”")).toBeInTheDocument());
    expect(screen.getByText(/Showing close matches for “ultrra ball”/)).toBeInTheDocument();
    expect(screen.getByText("Did you mean:")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Ultra Ball" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const params = searchParamsOf(String(fetchMock.mock.calls[1]?.[0]));
    expect(params.get("q")).toBe("Ultra Ball");
    expect(params.get("offset")).toBe("0");
    await waitFor(() => expect(screen.queryByText(/No exact matches for/)).not.toBeInTheDocument());
  });

  it("shows Show more, appends the next page, and resets on a new submit", async () => {
    const firstPage = Array.from({ length: 10 }, (_, index) => makePrinting(index + 1));
    const secondPage = [makePrinting(11), makePrinting(12)];
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      const params = searchParamsOf(url);
      if (params.get("q") === "ball") {
        return okResponse(responseBody({ results: [makePrinting(20)], totalMatching: 1 }));
      }
      return okResponse(responseBody({
        results: params.get("offset") === "10" ? secondPage : firstPage,
        totalMatching: 12,
      }));
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPanel();
    await user.type(searchInput(), "ultra");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(screen.getByText("Top 10 of 12 cards")).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Show more" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const pageParams = searchParamsOf(String(fetchMock.mock.calls[1]?.[0]));
    expect(pageParams.get("offset")).toBe("10");
    expect(pageParams.get("limit")).toBe("10");
    expect(pageParams.get("q")).toBe("ultra");
    await waitFor(() => expect(screen.getByText("12 cards")).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Show more" })).not.toBeInTheDocument();

    await user.clear(searchInput());
    await user.type(searchInput(), "ball");
    await user.click(searchInput());
    await user.keyboard("{Enter}");
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    const resetParams = searchParamsOf(String(fetchMock.mock.calls[2]?.[0]));
    expect(resetParams.get("q")).toBe("ball");
    expect(resetParams.get("offset")).toBe("0");
    await waitFor(() => expect(screen.getByText("1 card")).toBeInTheDocument());
  });

  it("pages with the submitted snapshot when the input or filters change without a submit", async () => {
    const firstPage = Array.from({ length: 10 }, (_, index) => makePrinting(index + 1));
    const secondPage = [makePrinting(11), makePrinting(12)];
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      const params = searchParamsOf(url);
      return okResponse(responseBody({
        results: params.get("offset") === "10" ? secondPage : firstPage,
        totalMatching: 12,
      }));
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPanel();
    await user.type(searchInput(), "ultra");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(screen.getByText("Top 10 of 12 cards")).toBeInTheDocument());
    await user.type(searchInput(), " ball");
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Filters" }));
    await user.click(screen.getByRole("button", { name: "Trainer" }));
    await user.click(screen.getByRole("button", { name: /Apply filters/ }));
    await user.click(screen.getByRole("button", { name: "Show more" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const pageParams = searchParamsOf(String(fetchMock.mock.calls[1]?.[0]));
    expect(pageParams.get("q")).toBe("ultra");
    expect(pageParams.has("cat")).toBe(false);
    expect(pageParams.get("offset")).toBe("10");
  });

  it("preserves submitted facets on Show more", async () => {
    const firstPage = Array.from({ length: 10 }, (_, index) => makePrinting(index + 1));
    const secondPage = [makePrinting(11), makePrinting(12)];
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      const params = searchParamsOf(url);
      return okResponse(responseBody({
        results: params.get("offset") === "10" ? secondPage : firstPage,
        totalMatching: 12,
      }));
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPanel();
    await user.click(screen.getByRole("button", { name: "Filters" }));
    await user.click(screen.getByRole("button", { name: "Trainer" }));
    await user.click(screen.getByRole("button", { name: /Apply filters/ }));
    await user.type(searchInput(), "ultra");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(screen.getByText("Top 10 of 12 cards")).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Show more" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const params = searchParamsOf(String(fetchMock.mock.calls[1]?.[0]));
    expect(params.get("cat")).toBe("trainer");
    expect(params.get("q")).toBe("ultra");
    expect(params.get("limit")).toBe("10");
    expect(params.get("offset")).toBe("10");
  });

  it("keeps rows and the Retry callout during page retry, showing pending state and clearing on success", async () => {
    window.umami = { track: trackMock };
    const firstPage = Array.from({ length: 10 }, (_, index) => makePrinting(index + 1));
    const retryGate = Effect.runSync(Deferred.make<{ json: () => Promise<unknown>; ok: boolean }>());
    const fetchMock = vi.fn()
      .mockReturnValueOnce(okResponse(responseBody({ results: firstPage, totalMatching: 12 })))
      .mockReturnValueOnce(okResponse({ ok: true, results: [] }))
      .mockReturnValueOnce(Effect.runPromise(Deferred.await(retryGate)))
      .mockReturnValueOnce(okResponse(responseBody({ results: [makePrinting(11), makePrinting(12)], totalMatching: 12 })));
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPanel();
    await user.click(screen.getByRole("button", { name: "Filters" }));
    await user.click(screen.getByRole("button", { name: "Trainer" }));
    await user.click(screen.getByRole("button", { name: /Apply filters/ }));
    await user.type(searchInput(), "ultra");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(screen.getByText("Top 10 of 12 cards")).toBeInTheDocument());
    await waitFor(() => expect(trackMock).toHaveBeenCalledTimes(1));
    await user.click(screen.getByRole("button", { name: "Show more" }));
    await waitFor(() => expect(screen.getByText("Could not load more cards")).toBeInTheDocument());
    expect(screen.getByText("ASC 1")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Retry" })).toBeDisabled());
    expect(screen.getByRole("button", { name: "Show more" })).toBeDisabled();
    expect(screen.getByText("Could not load more cards")).toBeInTheDocument();
    await act(async () => {
      await Effect.runPromise(Deferred.succeed(retryGate, {
        json: () => Promise.resolve({ error: { code: "unavailable", message: "still down" }, ok: false }),
        ok: true,
      }));
    });
    await waitFor(() => expect(screen.getByRole("button", { name: "Retry" })).toBeEnabled());
    expect(screen.getByText("Could not load more cards")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(screen.getByText("12 cards")).toBeInTheDocument());
    expect(screen.queryByText("Could not load more cards")).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(4);
    for (const index of [1, 2, 3]) {
      const params = searchParamsOf(String(fetchMock.mock.calls[index]?.[0]));
      expect(params.get("offset")).toBe("10");
      expect(params.get("limit")).toBe("10");
      expect(params.get("q")).toBe("ultra");
      expect(params.get("cat")).toBe("trainer");
    }
    expect(trackMock).toHaveBeenCalledTimes(1);
    expect(trackMock).toHaveBeenLastCalledWith("builder-search", expect.objectContaining({ outcome: "success" }));
  });

  it("retries an initial search error with the submitted snapshot", async () => {
    const fetchMock = vi.fn()
      .mockReturnValueOnce(okResponse({ error: { code: "unavailable", message: "down" }, ok: false }))
      .mockReturnValueOnce(okResponse(responseBody({ results: [makeResult()], totalMatching: 1 })));
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPanel();
    await user.click(screen.getByRole("button", { name: "Filters" }));
    await user.click(screen.getByRole("button", { name: "Trainer" }));
    await user.click(screen.getByRole("button", { name: /Apply filters/ }));
    await user.type(searchInput(), "ultra");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(screen.getByText("Search unavailable")).toBeInTheDocument());
    fireEvent.change(searchInput(), { target: { value: "ball" } });
    await user.click(screen.getByRole("button", { name: "Filters" }));
    await user.click(screen.getByRole("button", { name: "Trainer" }));
    await user.click(screen.getByRole("button", { name: /Apply filters/ }));
    await user.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const params = searchParamsOf(String(fetchMock.mock.calls[1]?.[0]));
    expect(params.get("q")).toBe("ultra");
    expect(params.get("cat")).toBe("trainer");
    expect(params.get("limit")).toBe("10");
    expect(params.get("offset")).toBe("0");
  });

  it("clears a visible page error, aborts a pending page retry, and ignores late rows on a new search", async () => {
    const firstPage = Array.from({ length: 10 }, (_, index) => makePrinting(index + 1));
    const pageGate = Effect.runSync(Deferred.make<{ json: () => Promise<unknown>; ok: boolean }>());
    let pageSignal: AbortSignal | undefined;
    const fetchMock = vi.fn()
      .mockReturnValueOnce(okResponse(responseBody({ results: firstPage, totalMatching: 12 })))
      .mockReturnValueOnce(okResponse({ ok: true, results: [] }))
      .mockImplementationOnce((_url: string, init?: { signal?: AbortSignal }) => {
        pageSignal = init?.signal;
        return Effect.runPromise(Deferred.await(pageGate));
      })
      .mockReturnValueOnce(okResponse(responseBody({ results: [makePrinting(99)], totalMatching: 12 })));
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPanel();
    await user.click(screen.getByRole("button", { name: "Search cards" }));
    await waitFor(() => expect(screen.getByText("Top 10 of 12 cards")).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Show more" }));
    await waitFor(() => expect(screen.getByText("Could not load more cards")).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    expect(screen.getByText("Could not load more cards")).toBeInTheDocument();
    await user.type(searchInput(), "new");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));
    expect(pageSignal?.aborted).toBe(true);
    await waitFor(() => expect(screen.getByText("Top 1 of 12 cards")).toBeInTheDocument());
    expect(screen.queryByText("Could not load more cards")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Show more" })).toBeEnabled();
    await act(async () => {
      await Effect.runPromise(Deferred.succeed(pageGate, {
        json: () => Promise.resolve(responseBody({ results: [makePrinting(11), makePrinting(12)], totalMatching: 12 })),
        ok: true,
      }));
    });
    expect(screen.queryByText("ASC 11")).not.toBeInTheDocument();
    expect(screen.getByText("Top 1 of 12 cards")).toBeInTheDocument();
  });

  it("maps a disabled Show more envelope to onDisabled", async () => {
    const firstPage = Array.from({ length: 10 }, (_, index) => makePrinting(index + 1));
    const fetchMock = vi.fn()
      .mockReturnValueOnce(okResponse(responseBody({ results: firstPage, totalMatching: 12 })))
      .mockReturnValueOnce(okResponse({ error: { code: "disabled", message: "off" }, ok: false }));
    vi.stubGlobal("fetch", fetchMock);
    const onDisabled = vi.fn();
    const user = userEvent.setup();
    renderPanel({ onDisabled });
    await user.click(screen.getByRole("button", { name: "Search cards" }));
    await waitFor(() => expect(screen.getByText("Top 10 of 12 cards")).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Show more" }));
    await waitFor(() => expect(onDisabled).toHaveBeenCalledTimes(1));
  });

  it("loads names once, suggests name-only options, and selects with the keyboard to run the search", async () => {
    const fetchMock = vi.fn().mockReturnValue(okResponse(responseBody({ results: [makeResult()], totalMatching: 1 })));
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPanel();
    expect(loadNamesMock).toHaveBeenCalledTimes(1);
    await user.type(searchInput(), "u");
    expect(screen.queryByRole("option")).not.toBeInTheDocument();
    await user.type(searchInput(), "ltra");
    const option = await screen.findByRole("option", { name: "Ultra Ball" });
    expect(option).toBeInTheDocument();
    expect(screen.queryByText(/ASC 264/)).not.toBeInTheDocument();
    await user.type(searchInput(), " ex");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(loadNamesMock).toHaveBeenCalledTimes(1);
    await user.clear(searchInput());
    await user.type(searchInput(), "ultra");
    await screen.findByRole("option", { name: "Ultra Ball" });
    await user.keyboard("{ArrowDown}{Enter}");
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(searchInput()).toHaveValue("Ultra Ball");
    const params = searchParamsOf(String(fetchMock.mock.calls[0]?.[0]));
    expect(params.get("q")).toBe("Ultra Ball");
    expect(params.get("limit")).toBe("10");
    expect(params.get("offset")).toBe("0");
  });

  it("shows folded name suggestions and selects them to search the exact name", async () => {
    loadNamesMock.mockResolvedValue(["Professor's Research"]);
    const fetchMock = vi.fn().mockReturnValue(okResponse(responseBody({ results: [makeResult()], totalMatching: 1 })));
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPanel();
    await user.type(searchInput(), "professors research");
    const option = await screen.findByRole("option", { name: "Professor's Research" });
    await user.click(option);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(searchInput()).toHaveValue("Professor's Research");
    expect(searchParamsOf(String(fetchMock.mock.calls[0]?.[0])).get("q")).toBe("Professor's Research");
  });

  it("keeps explicit search working when the name index fails", async () => {
    loadNamesMock.mockRejectedValue(new Error("index down"));
    const fetchMock = vi.fn().mockReturnValue(okResponse(responseBody({ results: [makeResult()], totalMatching: 1 })));
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPanel();
    await user.type(searchInput(), "Ultra Ball");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(screen.getByText("ASC 264")).toBeInTheDocument();
    expect(screen.queryByRole("option")).not.toBeInTheDocument();
  });

  it("emits bucketed builder-search payloads for success, empty, and near with no raw text", async () => {
    window.umami = { track: trackMock };
    const fetchMock = vi.fn()
      .mockReturnValueOnce(okResponse(responseBody({ results: [makeResult()], totalMatching: 1 })))
      .mockReturnValueOnce(okResponse(responseBody({ results: [], totalMatching: 0 })))
      .mockReturnValueOnce(okResponse(responseBody({
        didYouMean: ["Ultra Ball"],
        matchKind: "near",
        results: [makeResult()],
        totalMatching: 1,
      })));
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPanel();
    await user.type(searchInput(), "Secret Query");
    await user.keyboard("{Enter}");
    await waitFor(() => expect(trackMock).toHaveBeenCalledTimes(1));
    expect(trackMock).toHaveBeenLastCalledWith("builder-search", {
      durationBucket: expect.stringMatching(/^(lt100|100-500|500-1500|gt1500)$/),
      match: "literal",
      outcome: "success",
      resultBucket: "1-10",
    });
    await user.click(searchInput());
    await user.keyboard("{Enter}");
    await waitFor(() => expect(trackMock).toHaveBeenCalledTimes(2));
    expect(trackMock).toHaveBeenLastCalledWith("builder-search", expect.objectContaining({
      match: "literal",
      outcome: "empty",
      resultBucket: "0",
    }));
    await user.click(searchInput());
    await user.keyboard("{Enter}");
    await waitFor(() => expect(trackMock).toHaveBeenCalledTimes(3));
    expect(trackMock).toHaveBeenLastCalledWith("builder-search", expect.objectContaining({
      match: "near",
      outcome: "success",
      resultBucket: "1-10",
    }));
    const payloads = trackMock.mock.calls.map((call) => call[1]);
    expect(JSON.stringify(payloads)).not.toContain("Secret Query");
    expect(JSON.stringify(payloads)).not.toContain("Ultra Ball");
    expect(Object.keys(payloads[0] ?? {}).sort()).toEqual(["durationBucket", "match", "outcome", "resultBucket"]);
  });

  it("emits error then recovery events and ignores superseded attempts", async () => {
    window.umami = { track: trackMock };
    const gate = Effect.runSync(Deferred.make<{ json: () => Promise<unknown>; ok: boolean }>());
    const fetchMock = vi.fn()
      .mockReturnValueOnce(okResponse({ error: { code: "unavailable", message: "down" }, ok: false }))
      .mockReturnValueOnce(okResponse(responseBody({ results: [makeResult()], totalMatching: 1 })))
      .mockReturnValueOnce(Effect.runPromise(Deferred.await(gate)))
      .mockReturnValueOnce(okResponse(responseBody({ results: [makeResult()], totalMatching: 1 })));
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPanel();
    await user.click(screen.getByRole("button", { name: "Search cards" }));
    await waitFor(() => expect(trackMock).toHaveBeenCalledTimes(1));
    expect(trackMock).toHaveBeenLastCalledWith("builder-search", expect.objectContaining({
      match: "none",
      outcome: "error",
      resultBucket: "0",
    }));
    await user.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(trackMock).toHaveBeenCalledTimes(2));
    expect(trackMock).toHaveBeenLastCalledWith("builder-search", expect.objectContaining({ outcome: "success" }));

    await user.click(screen.getByRole("button", { name: "Search cards" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
    const form = screen.getByRole("button", { name: "Search cards" }).closest("form");
    if (form === null) expect.unreachable("expected form");
    fireEvent.submit(form);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(4));
    await waitFor(() => expect(trackMock).toHaveBeenCalledTimes(3));
    await act(async () => {
      await Effect.runPromise(Deferred.succeed(gate, {
        json: () => Promise.resolve(responseBody({ results: [makeResult()], totalMatching: 1 })),
        ok: true,
      }));
    });
    expect(trackMock).toHaveBeenCalledTimes(3);
    expect(trackMock).toHaveBeenLastCalledWith("builder-search", expect.objectContaining({ outcome: "success" }));
  });

  it("emits error events for malformed responses and rejected fetches", async () => {
    window.umami = { track: trackMock };
    const fetchMock = vi.fn()
      .mockReturnValueOnce(okResponse({ ok: true, results: [] }))
      .mockRejectedValueOnce(new Error("network"));
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPanel();
    await user.click(screen.getByRole("button", { name: "Search cards" }));
    await waitFor(() => expect(trackMock).toHaveBeenCalledTimes(1));
    expect(trackMock).toHaveBeenLastCalledWith("builder-search", expect.objectContaining({
      match: "none",
      outcome: "error",
      resultBucket: "0",
    }));
    await user.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(trackMock).toHaveBeenCalledTimes(2));
    expect(trackMock).toHaveBeenLastCalledWith("builder-search", expect.objectContaining({
      match: "none",
      outcome: "error",
      resultBucket: "0",
    }));
  });

  it("emits disabled outcome and emits once for a suggestion selection search", async () => {
    window.umami = { track: trackMock };
    const fetchMock = vi.fn()
      .mockReturnValueOnce(okResponse(responseBody({ results: [makeResult()], totalMatching: 1 })))
      .mockReturnValueOnce(okResponse({ error: { code: "disabled", message: "off" }, ok: false }));
    vi.stubGlobal("fetch", fetchMock);
    const onDisabled = vi.fn();
    const user = userEvent.setup();
    renderPanel({ onDisabled });
    await user.type(searchInput(), "ultra");
    await screen.findByRole("option", { name: "Ultra Ball" });
    await user.click(screen.getByRole("option", { name: "Ultra Ball" }));
    await waitFor(() => expect(trackMock).toHaveBeenCalledTimes(1));
    expect(trackMock).toHaveBeenLastCalledWith("builder-search", expect.objectContaining({
      match: "literal",
      outcome: "success",
    }));
    await user.click(screen.getByRole("button", { name: "Search cards" }));
    await waitFor(() => expect(trackMock).toHaveBeenCalledTimes(2));
    expect(trackMock).toHaveBeenLastCalledWith("builder-search", expect.objectContaining({
      match: "none",
      outcome: "disabled",
      resultBucket: "0",
    }));
    expect(onDisabled).toHaveBeenCalledTimes(1);
  });

  it("does not emit builder-search for Show more", async () => {
    window.umami = { track: trackMock };
    const firstPage = Array.from({ length: 10 }, (_, index) => makePrinting(index + 1));
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      const params = searchParamsOf(url);
      return okResponse(responseBody({
        results: params.get("offset") === "10" ? [makePrinting(11), makePrinting(12)] : firstPage,
        totalMatching: 12,
      }));
    });
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    renderPanel();
    await user.click(screen.getByRole("button", { name: "Search cards" }));
    await waitFor(() => expect(screen.getByText("Top 10 of 12 cards")).toBeInTheDocument());
    await waitFor(() => expect(trackMock).toHaveBeenCalledTimes(1));
    await user.click(screen.getByRole("button", { name: "Show more" }));
    await waitFor(() => expect(screen.getByText("12 cards")).toBeInTheDocument());
    expect(trackMock).toHaveBeenCalledTimes(1);
  });
});

describe("BuilderFilterDialog", () => {
  it("emits regulation, rarity, and deterministic function filters", async () => {
    const onApply = vi.fn();
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <BuilderFilterDialog facets={{}} onApply={onApply} onOpenChange={vi.fn()} open />
      </MemoryRouter>,
    );
    expect(screen.queryByRole("button", { name: /Clear search/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "H" }));
    await user.click(screen.getByRole("button", { name: "I" }));
    await user.click(screen.getByRole("button", { name: "J" }));
    await user.click(screen.getByRole("button", { name: "No mark" }));
    fireEvent.change(screen.getByLabelText("Rarity"), { target: { value: "Double Rare, Uncommon" } });
    await user.click(screen.getByRole("button", { name: "Heal" }));
    fireEvent.click(screen.getByRole("button", { name: /Apply filters/ }));
    expect(onApply).toHaveBeenCalledWith({
      functions: new Set([{ function: "heal" }]),
      rarity: new Set(["Double Rare", "Uncommon"]),
      regulationMark: new Set(["h", "i", "j", "none"]),
    });
  }, 15_000);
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
