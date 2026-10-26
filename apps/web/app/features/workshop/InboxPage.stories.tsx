import type { Meta, StoryObj } from "@storybook/react";

import { createRoutesStub } from "react-router";

import type { InboxActionData } from "./inbox-actions";
import type { InboxData } from "./inbox-loader";

import { InboxPage } from "./InboxPage";

const SAVED = Date.UTC(2026, 9, 12, 14, 30);

const DECK_HINT = {
  archetype: "Dragapult ex",
  format: "TEF-30C",
  hasDecklist: true,
  opponentArchetype: null,
};

const DATA: InboxData = {
  decks: [
    { id: "deck-1", name: "Dragapult" },
    { id: "deck-2", name: "Gardevoir" },
  ],
  rows: [
    {
      archetype: "Dragapult ex",
      deckHint: DECK_HINT,
      deviceLabel: "Gaming PC",
      logKey: "a".repeat(64),
      opponentName: "Izunzun",
      readable: true,
      result: "win",
      savedAt: SAVED,
    },
    {
      archetype: null,
      deckHint: null,
      deviceLabel: "Laptop",
      logKey: "b".repeat(64),
      opponentName: "Mewtwo99",
      readable: true,
      result: "loss",
      savedAt: SAVED - 3_600_000,
    },
    {
      archetype: null,
      deckHint: null,
      deviceLabel: "Gaming PC",
      logKey: "c".repeat(64),
      opponentName: null,
      readable: false,
      result: null,
      savedAt: SAVED - 7_200_000,
    },
  ],
};

const DECKLIST = "Pokémon: 4\n\nTrainer: 4\n\nEnergy: 4\n\nTotal Cards: 12\n";

const AMBIGUOUS: InboxActionData = {
  deckId: "deck-1",
  intent: "assign",
  ok: true,
  outcomes: [{ _tag: "ambiguous", logKey: "a".repeat(64), names: ["Izunzun", "cdierkens"] }],
};

function Story({ data, respond }: { readonly data: InboxData; readonly respond: InboxActionData }) {
  const Stub = createRoutesStub([
    {
      action: () => respond,
      Component: () => <InboxPage {...data} sessionStatus="ready" />,
      path: "/toolbelt/workshop/inbox",
    },
    {
      loader: () => ({ decklist: DECKLIST }),
      path: "/toolbelt/workshop/inbox-decklist",
    },
  ]);
  return <Stub initialEntries={["/toolbelt/workshop/inbox"]} />;
}

const meta: Meta<typeof Story> = {
  args: { data: DATA, respond: AMBIGUOUS },
  component: Story,
  title: "Workshop/InboxPage",
};

export default meta;

type InboxStory = StoryObj<typeof Story>;

export const WithLogs: InboxStory = {};

export const Empty: InboxStory = { args: { data: { decks: DATA.decks, rows: [] } } };

export const ActionFails: InboxStory = {
  args: { respond: { message: "PokeDojo couldn't reach its database. Try again in a moment.", ok: false, reason: "unavailable" } },
};

export const RowSaveFails: InboxStory = {
  args: {
    respond: { deckId: "deck-1", intent: "assign", ok: true, outcomes: [{ _tag: "failed", logKey: "a".repeat(64) }] },
  },
};
