import type { CardFunctionResult } from "@pokedojo/logic";
import type { Decklist } from "@pokedojo/types";

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";

import { DeckMetadataFields } from "../DeckMetadataFields";
import { BuilderDecklist } from "./BuilderDecklist";
import { BuilderResultList } from "./BuilderResultList";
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

  it("disables Add for an unknown category", () => {
    const unknown = makeResult({ category: "Other" });
    render(<BuilderResultList draftDecklist={emptyDecklist} onAdd={vi.fn()} results={[unknown]} />);
    expect(screen.getByRole("button", { name: /add ultra ball/i })).toBeDisabled();
    expect(screen.getByText("Unsupported card category")).toBeInTheDocument();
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
