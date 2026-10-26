import type { TrackerTokenStoreService } from "@pokedojo/logic";
import type { Deck, SyncedLog } from "@pokedojo/types";

import {
  InMemorySyncedLogStoreLayer,
  InMemoryWorkspaceStoreLayer,
  makeInMemoryTrackerTokenStore,
  SyncedLogStore,
  TrackerTokenStore,
  TrackerTokenStoreError,
  WorkspaceStore,
} from "@pokedojo/logic";
import { Effect, Layer, Option } from "effect";
import { describe, expect, it } from "vitest";

import { loadInbox } from "./inbox-loader";

const RAW_LOG = `Setup
Opponent chose tails for the opening coin flip.
me won the coin toss.
me decided to go first.
me drew 7 cards for the opening hand.
- 7 drawn cards.
   • Slowpoke, Slowking, Ultra Ball, Basic Psychic Energy, Basic Psychic Energy, Poké Pad, Kyurem
Opponent drew 7 cards for the opening hand.
- 7 drawn cards.
me played Slowpoke to the Active Spot.
Opponent played Snorunt to the Active Spot.

me's Turn
me drew Basic Psychic Energy.
me ended their turn.

Opponent's Turn
Opponent drew a card.
Opponent ended their turn.

me's Turn
me drew Slowking.
me evolved Slowpoke to Slowking in the Active Spot.
me's Slowking used Seek Inspiration on Opponent's Snorunt for 110 damage.
Opponent's Snorunt was Knocked Out!
me took a Prize card.
All Prize cards taken. me wins.
`;

const UID = "user-1";

const deck: Deck = {
  archetype: null,
  createdAt: 1_000,
  currentVersionId: "v-1",
  format: "TEF-30C",
  id: "deck-1",
  name: "Dragapult",
  notes: "",
  parentDeckId: null,
  ruleset: { id: "standard", label: "Standard" },
  updatedAt: 1_000,
};

const DECK_HINT: NonNullable<SyncedLog["deckHint"]> = {
  archetype: { cards: ["sharpedo", "toxtricity"], id: "limitless:354/1", label: "Sharpedo Toxtricity" },
  decklist: "Pokémon: 4\n\nTrainer: 4\n\nEnergy: 4\n\nTotal Cards: 12\n",
  format: "TEF-30C",
  identity: null,
  opponentArchetype: null,
};

const syncedLog = (id: string, overrides: Partial<SyncedLog> = {}): SyncedLog => ({
  appVersion: "1.4.0",
  deckHint: null,
  gameId: null,
  id,
  origin: "tracker",
  parseError: null,
  playerName: "me",
  preview: {
    localPlayerName: "me",
    opponentArchetypeDetected: "Gardevoir ex",
    opponentName: "Opponent",
    players: ["me", "Opponent"],
    winner: "local",
  },
  rawLog: RAW_LOG,
  receivedAt: 2_500,
  savedAt: 2_000,
  status: "pending",
  tokenId: null,
  ...overrides,
});

const tokenStore = Effect.runSync(
  makeInMemoryTrackerTokenStore({ generateToken: () => `pdj_${"a".repeat(43)}`, hashToken: () => "token-hash" }),
);

const brokenTokens: TrackerTokenStoreService = {
  ...tokenStore,
  listForUid: () => Effect.fail(new TrackerTokenStoreError({ message: "down" })),
};

const baseLayer = InMemorySyncedLogStoreLayer.pipe(Layer.provideMerge(InMemoryWorkspaceStoreLayer));

const run = <A, E>(
  program: Effect.Effect<A, E, SyncedLogStore | TrackerTokenStore | WorkspaceStore>,
  tokens: TrackerTokenStoreService = tokenStore,
) => Effect.runPromise(program.pipe(Effect.provide(Layer.merge(baseLayer, Layer.succeed(TrackerTokenStore, tokens)))));

const seed = (logs: readonly SyncedLog[]) =>
  Effect.gen(function* () {
    const workspace = yield* WorkspaceStore;
    const store = yield* SyncedLogStore;
    yield* workspace.saveDeck(deck);
    for (const log of logs) yield* store.create(log);
  });

describe("loadInbox", () => {
  it("maps pending logs to rows newest first with decks", async () => {
    const data = await run(
      Effect.gen(function* () {
        yield* seed([
          syncedLog("old", { savedAt: 1_000 }),
          syncedLog("lost", {
            preview: {
              localPlayerName: "me",
              opponentArchetypeDetected: null,
              opponentName: "Opponent",
              players: ["me", "Opponent"],
              winner: "opponent",
            },
            savedAt: 3_000,
          }),
          syncedLog("done", { rawLog: null, status: "assigned" }),
        ]);
        return yield* loadInbox({ profiles: [], uid: UID });
      }),
    );

    expect(data.decks).toEqual([{ id: "deck-1", name: "Dragapult" }]);
    expect(data.rows).toEqual([
      {
        archetype: null,
        deckHint: null,
        deviceLabel: null,
        logKey: "lost",
        opponentName: "Opponent",
        readable: true,
        result: "loss",
        savedAt: 3_000,
      },
      {
        archetype: "Gardevoir ex",
        deckHint: null,
        deviceLabel: null,
        logKey: "old",
        opponentName: "Opponent",
        readable: true,
        result: "win",
        savedAt: 1_000,
      },
    ]);
  });

  it("maps a tracker deck hint to the row's display fields", async () => {
    const data = await run(
      Effect.gen(function* () {
        yield* seed([syncedLog("hinted", { deckHint: DECK_HINT })]);
        return yield* loadInbox({ profiles: [], uid: UID });
      }),
    );
    expect(data.rows[0]?.deckHint).toEqual({
      archetype: "Sharpedo Toxtricity",
      format: "TEF-30C",
      hasDecklist: true,
      opponentArchetype: null,
    });
  });

  it("maps an opponent archetype and treats a blank decklist as absent", async () => {
    const hint = {
      ...DECK_HINT,
      decklist: "  ",
      opponentArchetype: { cards: [], id: null, label: "Gardevoir ex" },
    };
    const data = await run(
      Effect.gen(function* () {
        yield* seed([syncedLog("blank", { deckHint: hint })]);
        return yield* loadInbox({ profiles: [], uid: UID });
      }),
    );
    expect(data.rows[0]?.deckHint).toEqual({
      archetype: "Sharpedo Toxtricity",
      format: "TEF-30C",
      hasDecklist: false,
      opponentArchetype: "Gardevoir ex",
    });
  });

  it("shows an unknown side as no result", async () => {
    const data = await run(
      Effect.gen(function* () {
        yield* seed([
          syncedLog("side", {
            preview: {
              localPlayerName: null,
              opponentArchetypeDetected: null,
              opponentName: null,
              players: ["me", "Opponent"],
              winner: null,
            },
          }),
        ]);
        return yield* loadInbox({ profiles: [], uid: UID });
      }),
    );
    expect(data.rows[0]).toMatchObject({ opponentName: null, readable: true, result: null });
  });

  it("labels rows with the device that sent them", async () => {
    const data = await run(
      Effect.gen(function* () {
        const tokens = yield* TrackerTokenStore;
        const { record } = yield* tokens.mint({ label: "Gaming PC", now: 1, uid: UID });
        yield* seed([syncedLog("known", { tokenId: record.id }), syncedLog("revoked", { savedAt: 1, tokenId: "gone" })]);
        return yield* loadInbox({ profiles: [], uid: UID });
      }),
    );
    expect(data.rows.map((row) => row.deviceLabel)).toEqual(["Gaming PC", null]);
  });

  it("still lists rows when the device labels can't be read", async () => {
    const data = await run(
      Effect.gen(function* () {
        yield* seed([syncedLog("a", { tokenId: "token-hash" })]);
        return yield* loadInbox({ profiles: [], uid: UID });
      }),
      brokenTokens,
    );
    expect(data.rows).toMatchObject([{ deviceLabel: null, logKey: "a" }]);
  });

  it("marks a log that still can't be read as unreadable", async () => {
    const data = await run(
      Effect.gen(function* () {
        yield* seed([
          syncedLog("bad", {
            parseError: "line 2: nope",
            preview: null,
            rawLog: "Setup\nthis is not a battle log line\n",
          }),
        ]);
        return yield* loadInbox({ profiles: [], uid: UID });
      }),
    );
    expect(data.rows).toEqual([
      {
        archetype: null,
        deckHint: null,
        deviceLabel: null,
        logKey: "bad",
        opponentName: null,
        readable: false,
        result: null,
        savedAt: 2_000,
      },
    ]);
  });

  it("heals a log the parser can now read without writing it back", async () => {
    const { data, stored } = await run(
      Effect.gen(function* () {
        yield* seed([syncedLog("healed", { parseError: "line 9: old gap", preview: null })]);
        const data = yield* loadInbox({ profiles: [], uid: UID });
        const store = yield* SyncedLogStore;
        return { data, stored: yield* store.get("healed") };
      }),
    );
    expect(data.rows[0]).toMatchObject({ opponentName: "Opponent", readable: true, result: "win" });
    expect(Option.getOrThrow(stored)).toMatchObject({ parseError: "line 9: old gap", preview: null });
  });
});
