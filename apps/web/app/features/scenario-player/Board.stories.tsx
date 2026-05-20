import type { Meta, StoryObj } from "@storybook/react";
import { Board } from "./Board.js";
import type { BoardState } from "@pokedojo/types";

const playerBoard: BoardState = {
  active: "sv08-001",
  bench: ["sv08-005", "sv08-007"],
  hand: ["sv04.5-091", "sv08-010", "sv08-015", "swsh3.5-62"],
  discard: ["sv08-020"],
  prizes: 6,
  deckCount: 47,
};

const opponentBoard: BoardState = {
  active: "sv08-010",
  bench: ["sv08-015", "sv08-007"],
  hand: [],
  discard: [],
  prizes: 6,
  deckCount: 53,
};

const meta: Meta<typeof Board> = {
  title: "ScenarioPlayer/Board",
  component: Board,
  tags: ["autodocs"],
  parameters: { layout: "fullscreen" },
  args: {
    playerBoard,
    opponentBoard,
    opponentHandCount: 6,
  },
};
export default meta;
type Story = StoryObj<typeof Board>;

export const Default: Story = {};

export const WithCardClick: Story = {
  args: {
    onCardClick: (id: string) => alert(`Card clicked: ${id}`),
  },
};

export const WithDiscardInspect: Story = {
  args: {
    onDiscardInspect: (owner: "player" | "opponent") =>
      alert(`Inspect ${owner} discard`),
    onCardClick: (id: string) => alert(`Card clicked: ${id}`),
  },
};

export const EmptyBoard: Story = {
  args: {
    playerBoard: {
      active: "",
      bench: [],
      hand: [],
      discard: [],
      prizes: 6,
      deckCount: 60,
    },
    opponentBoard: {
      active: "",
      bench: [],
      hand: [],
      discard: [],
      prizes: 6,
      deckCount: 60,
    },
    opponentHandCount: 0,
  },
};
