import type { CardFace } from "@pokedojo/logic";

import { parseDecklist, toDecklist } from "@pokedojo/logic";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRoutesStub } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DeckList } from "./DeckList";

const DECKLIST = {
  sections: [
    {
      entries: [
        { count: 4, name: "N's Zorua", ref: { collectorNumber: "97", setCode: "JTG" } },
        { count: 2, name: "N's Zekrom", ref: { collectorNumber: "155", setCode: "ASC" } },
      ],
      type: "Pokémon" as const,
    },
    {
      entries: [
        { count: 1, name: "Lugia V", ref: { collectorNumber: "138", setCode: "SIT" } },
      ],
      type: "Trainer" as const,
    },
  ],
};

function makeCard(overrides: Partial<CardFace>): CardFace {
  return {
    abilities: null,
    attacks: null,
    effect: null,
    energyType: null,
    evolveFrom: null,
    hp: null,
    image: null,
    localId: null,
    name: "Card",
    rarity: null,
    regulationMark: null,
    resistances: null,
    retreat: null,
    setId: null,
    setName: "Set",
    stage: null,
    subtypes: null,
    suffix: null,
    trainerType: null,
    types: null,
    weaknesses: null,
    ...overrides,
  };
}

const CARDS: Record<string, CardFace> = {
  "ASC-155": makeCard({
    localId: "155",
    name: "N's Zekrom",
    rarity: "Illustration rare",
    regulationMark: "H",
    setName: "Ascended Heroes",
  }),
  "JTG-97": makeCard({
    localId: "097",
    name: "N's Zorua",
    rarity: "Double rare",
    regulationMark: "H",
    setName: "Journey Together",
  }),
  "SIT-138": makeCard({
    localId: "138",
    name: "Lugia V",
    rarity: "Ultra Rare",
    regulationMark: "F",
    setName: "Silver Tempest",
  }),
};

const Stub = createRoutesStub([
  { Component: () => <h1>Card detail page</h1>, path: "/cards/:setCode/:collectorNumber" },
  { Component: () => <DeckList decklist={DECKLIST} />, path: "/" },
]);

const StubWithCards = createRoutesStub([
  { Component: () => <h1>Card detail page</h1>, path: "/cards/:setCode/:collectorNumber" },
  { Component: () => <DeckList cards={CARDS} decklist={DECKLIST} />, path: "/" },
]);

function stubClipboardUnavailable() {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: undefined,
  });
}

function stubClipboardWrite(writeText: Clipboard["writeText"]) {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
}

describe("DeckList", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("renders section headers with totals", () => {
    render(<Stub initialEntries={["/"]} />);
    expect(screen.getByRole("heading", { name: "Pokémon6" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Trainer1" })).toBeInTheDocument();
  });

  it("renders a row with count, thumbnail, and a CardLink to the card detail page", () => {
    const { container } = render(<Stub initialEntries={["/"]} />);
    const link = screen.getByRole("link", { name: "N's Zorua" });
    expect(link).toHaveAttribute("href", "/cards/JTG/97");
    expect(screen.getByText("4")).toBeInTheDocument();
    const img = container.querySelector("img");
    expect(img?.src).toBe("https://storage.googleapis.com/cdn.pokedojo.pro/sv09/097.jpg");
  });

  it("renders a legacy (non-self-hosted) row with a TCGdex fallback thumbnail", () => {
    const { container } = render(<Stub initialEntries={["/"]} />);
    expect(screen.getByRole("link", { name: "Lugia V" })).toBeInTheDocument();
    const srcs = Array.from(container.querySelectorAll("img")).map((img) => img.src);
    expect(srcs).toHaveLength(3);
    expect(srcs).toContain("https://assets.tcgdex.net/en/swsh/swsh12/138/high.webp");
  });

  it("renders a row whose set is absent from the catalog without a thumbnail", () => {
    const UnknownStub = createRoutesStub([
      {
        Component: () => (
          <DeckList
            decklist={{
              sections: [
                { entries: [{ count: 1, name: "Mystery", ref: { collectorNumber: "1", setCode: "NOTASET" } }], type: "Trainer" },
              ],
            }}
          />
        ),
        path: "/",
      },
    ]);
    const { container } = render(<UnknownStub initialEntries={["/"]} />);
    expect(screen.getByRole("link", { name: "Mystery" })).toBeInTheDocument();
    expect(container.querySelectorAll("img")).toHaveLength(0);
  });

  it("renders an empty state for an empty decklist", () => {
    const EmptyStub = createRoutesStub([
      { Component: () => <DeckList decklist={{ sections: [] }} />, path: "/" },
    ]);
    render(<EmptyStub initialEntries={["/"]} />);
    expect(screen.getByText("No cards")).toBeInTheDocument();
  });

  it("renders valid entries when a decklist parsed with errors has partial results", () => {
    const parsed = parseDecklist("Pokémon: 2\n1 Pikachu SVE 1\n2 Boss's Orders PAL");
    expect(parsed.errors).toHaveLength(1);
    const decklist = toDecklist(parsed);
    const ErrorStub = createRoutesStub([
      { Component: () => <h1>Card detail page</h1>, path: "/cards/:setCode/:collectorNumber" },
      { Component: () => <DeckList decklist={decklist} />, path: "/" },
    ]);

    render(<ErrorStub initialEntries={["/"]} />);
    expect(screen.getByRole("link", { name: "Pikachu" })).toBeInTheDocument();
  });

  it("renders footer line when cards are provided", () => {
    render(<StubWithCards initialEntries={["/"]} />);
    expect(screen.getByText("Journey Together · 097 · Double rare · H")).toBeInTheDocument();
    expect(screen.getByText("Ascended Heroes · 155 · Illustration rare · H")).toBeInTheDocument();
  });

  it("does not render footer lines when cards are not provided", () => {
    render(<Stub initialEntries={["/"]} />);
    expect(screen.queryByText("Journey Together · 097 · Double rare · H")).not.toBeInTheDocument();
  });

  it("copies the decklist as TCG Live import text", async () => {
    const writeText = vi.fn<Clipboard["writeText"]>().mockResolvedValue(undefined);
    const user = userEvent.setup();
    stubClipboardWrite(writeText);

    render(<Stub initialEntries={["/"]} />);
    await user.click(screen.getByRole("button", { name: "Copy list" }));

    expect(writeText).toHaveBeenCalledWith(
      [
        "Pokémon: 6",
        "4 N's Zorua JTG 97",
        "2 N's Zekrom ASC 155",
        "",
        "Trainer: 1",
        "1 Lugia V SIT 138",
        "",
        "Total Cards: 7",
      ].join("\n"),
    );
    expect(await screen.findByText("Copied")).toBeInTheDocument();
  });

  it("shows an inline error when clipboard writing fails", async () => {
    const writeText = vi.fn<Clipboard["writeText"]>().mockRejectedValue(new DOMException("Denied", "NotAllowedError"));
    const user = userEvent.setup();
    stubClipboardWrite(writeText);

    render(<Stub initialEntries={["/"]} />);
    await user.click(screen.getByRole("button", { name: "Copy list" }));

    expect(await screen.findByText("Couldn't copy decklist")).toBeInTheDocument();
    expect(screen.getByText("Your browser blocked clipboard access.")).toBeInTheDocument();
  });

  it("shows an inline error when clipboard is unavailable", async () => {
    const user = userEvent.setup();
    stubClipboardUnavailable();

    render(<Stub initialEntries={["/"]} />);
    await user.click(screen.getByRole("button", { name: "Copy list" }));

    expect(await screen.findByText("Couldn't copy decklist")).toBeInTheDocument();
  });

  it("keeps the button loading when a previous copied timeout expires during a new write", async () => {
    vi.useFakeTimers();
    const pendingWrite = Promise.withResolvers<void>();
    const writeText = vi
      .fn<Clipboard["writeText"]>()
      .mockResolvedValueOnce(undefined)
      .mockReturnValueOnce(pendingWrite.promise);
    stubClipboardWrite(writeText);

    render(<Stub initialEntries={["/"]} />);
    fireEvent.click(screen.getByRole("button", { name: "Copy list" }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByText("Copied")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Copy list" }));
    expect(screen.getByRole("button", { name: "Copy list" })).toBeDisabled();

    await act(async () => {
      vi.advanceTimersByTime(2_000);
    });

    expect(screen.getByRole("button", { name: "Copy list" })).toBeDisabled();
  });
});
