import type { SyncedLogStoreService } from "@pokedojo/logic";
import type { Deck, FormatWindowDoc, SyncedLog } from "@pokedojo/types";

import {
  InMemorySyncedLogStoreLayer,
  InMemoryWorkspaceStoreLayer,
  SyncedLogStore,
  SyncedLogStoreError,
  WorkspaceStore,
  WorkspaceStoreError,
} from "@pokedojo/logic";
import { Data, Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";

import { inboxAction, inboxActionStatus } from "./inbox-actions";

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

const AMBIGUOUS_LOG = `Setup
Izunzun chose tails for the opening coin flip.
cdierkens won the coin toss.
cdierkens decided to go first.
Izunzun drew 7 cards for the opening hand.
- 7 drawn cards.
cdierkens drew 7 cards for the opening hand.
- 7 drawn cards.
Izunzun played Munkidori to the Active Spot.
cdierkens played Applin to the Active Spot.

cdierkens's Turn
cdierkens drew a card.
cdierkens ended their turn.

Izunzun's Turn
Izunzun drew a card.
Izunzun ended their turn.
`;

const KEY_A = "a".repeat(64);
const KEY_B = "b".repeat(64);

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

const syncedLog = (id: string, overrides: Partial<SyncedLog> = {}): SyncedLog => ({
  appVersion: "1.4.0",
  deckHint: null,
  gameId: null,
  id,
  origin: "tracker",
  parseError: null,
  playerName: null,
  preview: null,
  rawLog: RAW_LOG,
  receivedAt: 2_500,
  savedAt: 2_000,
  status: "pending",
  tokenId: null,
  ...overrides,
});

class ProfilesDown extends Data.TaggedError("ProfilesDown")<{ readonly message: string }> {}

const profiles = Effect.succeed([]);

const form = (fields: Record<string, readonly string[] | string>) => {
  const body = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    for (const item of typeof value === "string" ? [value] : value) body.append(key, item);
  }
  return body;
};

const layer = InMemorySyncedLogStoreLayer.pipe(Layer.provideMerge(InMemoryWorkspaceStoreLayer));

const seed = (logs: readonly SyncedLog[]) =>
  Effect.gen(function* () {
    const workspace = yield* WorkspaceStore;
    const store = yield* SyncedLogStore;
    yield* workspace.saveDeck(deck);
    yield* workspace.saveDeckVersion({ changeNote: null, createdAt: 1_000, deckId: deck.id, decklist: { sections: [] }, id: "v-1" });
    for (const log of logs) yield* store.create(log);
  });

const act = (
  fields: Record<string, readonly string[] | string>,
  options: {
    readonly currentWindow?: FormatWindowDoc | null;
    readonly logs?: readonly SyncedLog[];
    readonly profiles?: Effect.Effect<readonly never[], ProfilesDown>;
  } = {},
) =>
  Effect.runPromise(
    Effect.gen(function* () {
      yield* seed(options.logs ?? [syncedLog(KEY_A)]);
      const result = yield* inboxAction({
        currentWindow: options.currentWindow ?? null,
        form: form(fields),
        loadProfiles: options.profiles ?? profiles,
      });
      const workspace = yield* WorkspaceStore;
      const store = yield* SyncedLogStore;
      const decks = yield* workspace.listDecks;
      const games = (yield* Effect.forEach(decks, (d) => workspace.listGamesForDeck(d.id))).flat();
      return { decks, games, pending: yield* store.listPending, result, status: inboxActionStatus(result) };
    }).pipe(Effect.provide(layer)),
  );

describe("inboxAction", () => {
  it("assigns rows to a deck and returns per-row outcomes", async () => {
    const out = await act(
      { deckId: deck.id, intent: "assign", logKey: [KEY_A, KEY_B] },
      { logs: [syncedLog(KEY_A, { playerName: "me" }), syncedLog(KEY_B, { rawLog: AMBIGUOUS_LOG })] },
    );
    expect(out.status).toBe(200);
    expect(out.result).toMatchObject({
      deckId: deck.id,
      intent: "assign",
      ok: true,
      outcomes: [
        { _tag: "assigned", logKey: KEY_A },
        { _tag: "ambiguous", logKey: KEY_B, names: expect.arrayContaining(["Izunzun", "cdierkens"]) },
      ],
    });
    expect(out.games).toMatchObject([{ deckId: deck.id, localPlayerName: "me" }]);
    expect(out.pending.map((log) => log.id)).toEqual([KEY_B]);
  });

  it("assigns a single ambiguous row with the picked side", async () => {
    const out = await act(
      { deckId: deck.id, intent: "assign", localPlayerName: "cdierkens", logKey: KEY_B },
      { logs: [syncedLog(KEY_B, { rawLog: AMBIGUOUS_LOG })] },
    );
    expect(out.result).toMatchObject({ ok: true, outcomes: [{ _tag: "assigned", logKey: KEY_B }] });
    expect(out.games).toMatchObject([{ localPlayerName: "cdierkens" }]);
  });

  it("creates a named deck and assigns into it", async () => {
    const out = await act({ deckName: "Gholdengo", intent: "assign-new-deck", logKey: KEY_A }, { logs: [syncedLog(KEY_A, { playerName: "me" })] });
    const created = out.decks.find((d) => d.name === "Gholdengo");
    expect(created).toBeDefined();
    expect(out.result).toMatchObject({ deckId: created?.id, intent: "assign", ok: true, outcomes: [{ _tag: "assigned" }] });
    expect(out.games).toMatchObject([{ deckId: created?.id }]);
  });

  it("returns the created deck when assigning into it fails, so a retry reuses it", async () => {
    const out = await Effect.runPromise(
      Effect.gen(function* () {
        yield* seed([syncedLog(KEY_A, { playerName: "me" })]);
        const workspace = yield* WorkspaceStore;
        const result = yield* inboxAction({
          currentWindow: null,
          form: form({ deckName: "Gholdengo", intent: "assign-new-deck", logKey: KEY_A }),
          loadProfiles: profiles,
        }).pipe(
          Effect.provideService(WorkspaceStore, {
            ...workspace,
            listVersionsForDeck: () => Effect.fail(new WorkspaceStoreError({ message: "down" })),
          }),
        );
        return { decks: yield* workspace.listDecks, result };
      }).pipe(Effect.provide(layer)),
    );
    const created = out.decks.find((d) => d.name === "Gholdengo");
    expect(created).toBeDefined();
    expect(out.result).toEqual({
      createdDeck: { id: created?.id, name: "Gholdengo" },
      message: expect.any(String),
      ok: false,
      reason: "unavailable",
    });
  });

  it("creates a default-named deck when the name is blank", async () => {
    const out = await act({ deckName: "", intent: "assign-new-deck", logKey: KEY_A });
    expect(out.decks).toHaveLength(2);
    expect(out.result).toMatchObject({ ok: true });
  });

  it("creates a Standard deck with the current window", async () => {
    const out = await act(
      { deckName: "Current", intent: "assign-new-deck", logKey: KEY_A },
      {
        currentWindow: {
          fetchedAt: "2026-10-22T00:00:00.000Z",
          label: "TEF-30C",
          ruleset: { id: "standard", label: "Standard" },
          sourceUrl: "https://limitlesstcg.com/decks",
        },
      },
    );
    expect(out.decks.find((deck) => deck.name === "Current")).toMatchObject({
      format: "TEF-30C",
      ruleset: { id: "standard", label: "Standard" },
    });
  });

  it("dismisses rows and returns the count", async () => {
    const out = await act(
      { intent: "dismiss", logKey: [KEY_A, KEY_B] },
      { logs: [syncedLog(KEY_A), syncedLog(KEY_B, { gameId: "g", rawLog: null, status: "assigned" })] },
    );
    expect(out.result).toEqual({ dismissed: 1, intent: "dismiss", ok: true });
    expect(out.pending).toEqual([]);
  });

  it.each([
    ["an unknown intent", { intent: "explode", logKey: KEY_A }],
    ["a malformed log key", { deckId: deck.id, intent: "assign", logKey: "nope" }],
    ["no rows", { deckId: deck.id, intent: "assign" }],
    ["a side with several rows", { deckId: deck.id, intent: "assign", localPlayerName: "me", logKey: [KEY_A, KEY_B] }],
    ["assign without a deck", { intent: "assign", logKey: KEY_A }],
  ])("rejects %s as invalid", async (_name, fields) => {
    const out = await act(fields);
    expect(out.result).toMatchObject({ ok: false, reason: "invalid" });
    expect(out.status).toBe(400);
    expect(out.pending).toHaveLength(1);
  });

  it("reports a deck that no longer exists as not-found", async () => {
    const out = await act({ deckId: "gone", intent: "assign", logKey: KEY_A });
    expect(out.result).toMatchObject({ ok: false, reason: "not-found" });
    expect(out.status).toBe(404);
  });

  it("answers unavailable when the archetype profiles can't load", async () => {
    const out = await act(
      { deckId: deck.id, intent: "assign", logKey: KEY_A },
      { profiles: Effect.fail(new ProfilesDown({ message: "down" })) },
    );
    expect(out.result).toMatchObject({ ok: false, reason: "unavailable" });
    expect(out.status).toBe(503);
    expect(out.pending).toHaveLength(1);
  });

  it("passes a row's failed store write through as a failed outcome", async () => {
    const result = await Effect.runPromise(
      Effect.gen(function* () {
        yield* seed([syncedLog(KEY_A, { playerName: "me" })]);
        const store = yield* SyncedLogStore;
        return yield* inboxAction({
          currentWindow: null,
          form: form({ deckId: deck.id, intent: "assign", logKey: KEY_A }),
          loadProfiles: profiles,
        }).pipe(
          Effect.provideService(SyncedLogStore, {
            ...store,
            assign: () => Effect.fail(new SyncedLogStoreError({ message: "down" })),
          }),
        );
      }).pipe(Effect.provide(layer)),
    );
    expect(result).toEqual({ deckId: deck.id, intent: "assign", ok: true, outcomes: [{ _tag: "failed", logKey: KEY_A }] });
    expect(inboxActionStatus(result)).toBe(200);
  });

  it("answers unavailable when the store is down", async () => {
    const down = Effect.fail(new SyncedLogStoreError({ message: "down" }));
    const broken: SyncedLogStoreService = {
      assign: () => down,
      countPending: down,
      create: () => down,
      dismiss: () => down,
      dismissAssigned: () => down,
      findByGameId: () => down,
      get: () => down,
      importAssign: () => down,
      listPending: down,
      pasteAssign: () => down,
      recordExistingGame: () => down,
      save: () => down,
    };
    const result = await Effect.runPromise(
      inboxAction({ currentWindow: null, form: form({ intent: "dismiss", logKey: KEY_A }), loadProfiles: profiles }).pipe(
        Effect.provide(Layer.merge(Layer.succeed(SyncedLogStore, broken), InMemoryWorkspaceStoreLayer)),
      ),
    );
    expect(result).toMatchObject({ ok: false, reason: "unavailable" });
    expect(inboxActionStatus(result)).toBe(503);
  });
});
