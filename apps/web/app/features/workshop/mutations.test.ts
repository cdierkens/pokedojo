import type { Deck, SyncedLog } from "@pokedojo/types";

import { battleLogKey } from "@pokedojo/db";
import {
  InMemorySyncedLogStoreLayer,
  InMemoryWorkspaceStoreLayer,
  type SyncedLogPasteResult,
  SyncedLogStore,
  SyncedLogStoreError,
  WorkspaceStore,
  WorkspaceStoreError,
} from "@pokedojo/logic";
import { Cause, Effect, Exit, Layer, Option } from "effect";
import { describe, expect, it } from "vitest";

import {
  addGame,
  buildGameFromLog,
  confirmOpponentArchetype,
  createDeck,
  createStandardDeck,
  deleteDeck,
  deleteGame,
  exportBundle,
  saveDeck,
} from "./mutations";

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

const SINGLE_PLAYER_LOG = `Setup
cdierkens chose tails for the opening coin flip.
cdierkens decided to go first.
cdierkens drew 7 cards for the opening hand.
- 7 drawn cards.
cdierkens played Applin to the Active Spot.
`;

const Stores = InMemorySyncedLogStoreLayer.pipe(Layer.provideMerge(InMemoryWorkspaceStoreLayer));

const run = <A, E>(program: Effect.Effect<A, E, SyncedLogStore | WorkspaceStore>) =>
  Effect.runPromise(program.pipe(Effect.provide(Stores)));

const runExit = <A, E>(program: Effect.Effect<A, E, SyncedLogStore | WorkspaceStore>) =>
  Effect.runPromise(Effect.exit(program).pipe(Effect.provide(Stores)));

const withStore = <A, E>(f: (store: WorkspaceStore["Type"]) => Effect.Effect<A, E>) =>
  Effect.gen(function* () {
    const store = yield* WorkspaceStore;
    return yield* f(store);
  });

const failureTag = (exit: Exit.Exit<unknown, { readonly _tag: string }>): null | string =>
  Exit.isFailure(exit) && Cause.isFailType(exit.cause) ? exit.cause.error._tag : null;

describe("createDeck", () => {
  it("saves a deck with an empty initial version and defaults a blank name", async () => {
    const result = await run(
      Effect.gen(function* () {
        const deck = yield* createDeck("   ");
        const store = yield* WorkspaceStore;
        const version = yield* store.getDeckVersion(deck.currentVersionId);
        return { deck, version: Option.getOrNull(version) };
      }),
    );
    expect(result.deck.name).toBe("Untitled deck");
    expect(result.deck.id.startsWith("deck-")).toBe(true);
    expect(result.deck.ruleset).toEqual({ id: "standard", label: "Standard" });
    expect(result.deck.format).toBeNull();
    expect(result.version?.deckId).toBe(result.deck.id);
    expect(result.version?.decklist).toEqual({ sections: [] });
  });

  it("trims the provided name", async () => {
    const deck = await run(createDeck("  Slowking  "));
    expect(deck.name).toBe("Slowking");
  });

  it("seeds Standard with a provided current window", async () => {
    const deck = await run(
      createStandardDeck("Deck", {
        fetchedAt: "2026-10-22T00:00:00.000Z",
        label: "TEF-30C",
        ruleset: { id: "standard", label: "Standard" },
        sourceUrl: "https://limitlesstcg.com/decks",
      }),
    );
    expect(deck.ruleset).toEqual({ id: "standard", label: "Standard" });
    expect(deck.format).toBe("TEF-30C");
  });
});

describe("saveDeck", () => {
  it("records a new version from the pasted decklist and repoints the deck", async () => {
    const result = await run(
      Effect.gen(function* () {
        const created = yield* createDeck("Old");
        const saved = yield* saveDeck(created.id, {
          archetype: "  ",
          decklistText: "Pokémon: 1\n1 Slowking SCR 58",
          name: "New",
          notes: "n",
        });
        const store = yield* WorkspaceStore;
        const versions = yield* store.listVersionsForDeck(created.id);
        const version = yield* store.getDeckVersion(saved.currentVersionId);
        return { created, saved, version: Option.getOrNull(version), versions };
      }),
    );
    expect(result.saved.name).toBe("New");
    expect(result.saved.archetype).toBeNull();
    expect(result.saved.currentVersionId).not.toBe(result.created.currentVersionId);
    expect(result.versions).toHaveLength(2);
    expect(result.version?.decklist.sections[0]?.entries[0]?.name).toBe("Slowking");
  });

  it("preserves ruleset and format on save", async () => {
    const saved = await run(
      Effect.gen(function* () {
        const created = yield* createDeck("Deck");
        const store = yield* WorkspaceStore;
        yield* store.saveDeck({ ...created, format: "TEF-30C" });
        return yield* saveDeck(created.id, {
          archetype: "",
          decklistText: "Pokémon: 1\n1 Slowking SCR 58",
          name: "Deck",
          notes: "",
        });
      }),
    );
    expect(saved.ruleset).toEqual({ id: "standard", label: "Standard" });
    expect(saved.format).toBe("TEF-30C");
  });

  it("fails with WorkshopNotFoundError for a deck outside the workspace", async () => {
    const exit = await runExit(saveDeck("missing", { archetype: "", decklistText: "", name: "x", notes: "" }));
    expect(failureTag(exit)).toBe("WorkshopNotFoundError");
  });

  it("updates metadata without adding a version when the decklist is unchanged", async () => {
    const result = await run(
      Effect.gen(function* () {
        const created = yield* createDeck("Deck");
        const first = yield* saveDeck(created.id, {
          archetype: "",
          decklistText: "Pokémon: 1\n1 Slowking SCR 58",
          name: "Deck",
          notes: "",
        });
        const store = yield* WorkspaceStore;
        const before = yield* store.listVersionsForDeck(created.id);
        const second = yield* saveDeck(created.id, {
          archetype: "",
          decklistText: "Pokémon: 1\n1 Slowking SCR 58",
          metadata: {
            currentWindow: {
              fetchedAt: "2026-10-22T00:00:00.000Z",
              label: "TEF-30C",
              ruleset: { id: "standard", label: "Standard" },
              sourceUrl: "https://limitlesstcg.com/decks",
            },
            format: "TEF-30C",
            ruleset: { id: "standard", label: "Standard" },
          },
          name: "Renamed",
          notes: "n",
        });
        const after = yield* store.listVersionsForDeck(created.id);
        return { after, before, first, second };
      }),
    );

    expect(result.after).toHaveLength(result.before.length);
    expect(result.second.currentVersionId).toBe(result.first.currentVersionId);
    expect(result.second.name).toBe("Renamed");
    expect(result.second.format).toBe("TEF-30C");
  });

  it("does not create a version for a stored decklist that cannot round-trip text losslessly", async () => {
    const result = await run(
      Effect.gen(function* () {
        const created = yield* createDeck("Round trip");
        const store = yield* WorkspaceStore;
        const special = {
          sections: [
            {
              entries: [{ count: 4, name: "Exeggcute", ref: { collectorNumber: "1", setCode: "30C" } }],
              type: "Pokémon" as const,
            },
            { entries: [], type: "Energy" as const },
          ],
        };
        yield* store.saveDeckVersion({
          changeNote: null,
          createdAt: 1,
          deckId: created.id,
          decklist: special,
          id: "v-special",
        });
        yield* store.saveDeck({ ...created, currentVersionId: "v-special" });
        const before = yield* store.listVersionsForDeck(created.id);
        const saved = yield* saveDeck(created.id, {
          archetype: "",
          decklistText: "Pokémon: 4\n4 Exeggcute 30C 1",
          name: "Round trip",
          notes: "",
        });
        const after = yield* store.listVersionsForDeck(created.id);
        const version = Option.getOrNull(yield* store.getDeckVersion("v-special"));
        return { after, before, saved, version };
      }),
    );

    expect(result.after).toHaveLength(result.before.length);
    expect(result.saved.currentVersionId).toBe("v-special");
    expect(result.version?.decklist).toEqual({
      sections: [
        {
          entries: [{ count: 4, name: "Exeggcute", ref: { collectorNumber: "1", setCode: "30C" } }],
          type: "Pokémon",
        },
        { entries: [], type: "Energy" },
      ],
    });
  });

  it("adds exactly one version when the decklist changes", async () => {
    const result = await run(
      Effect.gen(function* () {
        const created = yield* createDeck("Deck");
        const first = yield* saveDeck(created.id, {
          archetype: "",
          decklistText: "Pokémon: 1\n1 Slowking SCR 58",
          name: "Deck",
          notes: "",
        });
        const store = yield* WorkspaceStore;
        const before = yield* store.listVersionsForDeck(created.id);
        const second = yield* saveDeck(created.id, {
          archetype: "",
          decklistText: "Pokémon: 2\n1 Slowking SCR 58\n1 Scyther TEF 1",
          name: "Deck",
          notes: "",
        });
        const after = yield* store.listVersionsForDeck(created.id);
        return { after, before, first, second };
      }),
    );

    expect(result.after).toHaveLength(result.before.length + 1);
    expect(result.second.currentVersionId).not.toBe(result.first.currentVersionId);
  });

  it("rejects malformed decklists with InvalidDecklistError and writes nothing", async () => {
    const result = await run(
      Effect.gen(function* () {
        const created = yield* createDeck("Malformed");
        const store = yield* WorkspaceStore;
        const beforeDeck = Option.getOrNull(yield* store.getDeck(created.id));
        const beforeVersions = yield* store.listVersionsForDeck(created.id);
        const exit = yield* Effect.exit(
          saveDeck(created.id, {
            archetype: "",
            decklistText: "4 Exeggcute SVI 1",
            name: "Changed",
            notes: "changed",
          }),
        );
        const afterDeck = Option.getOrNull(yield* store.getDeck(created.id));
        const afterVersions = yield* store.listVersionsForDeck(created.id);
        return { afterDeck, afterVersions, beforeDeck, beforeVersions, exit };
      }),
    );

    expect(failureTag(result.exit)).toBe("InvalidDecklistError");
    const error =
      Exit.isFailure(result.exit) && Cause.isFailType(result.exit.cause) ? result.exit.cause.error : null;
    expect(error).toMatchObject({
      _tag: "InvalidDecklistError",
      errors: [expect.objectContaining({ line: 1, rawLine: "4 Exeggcute SVI 1" })],
      message: expect.stringContaining("Line 1"),
    });
    expect(result.afterVersions).toHaveLength(result.beforeVersions.length);
    expect(result.afterDeck).toEqual(result.beforeDeck);
  });

  it("preserves a 30C entry when a clean decklist creates a version", async () => {
    const result = await run(
      Effect.gen(function* () {
        const created = yield* createDeck("30C Deck");
        const saved = yield* saveDeck(created.id, {
          archetype: "",
          decklistText: "Pokémon: 4\n4 Exeggcute 30C 1",
          name: "30C Deck",
          notes: "",
        });
        const store = yield* WorkspaceStore;
        const version = Option.getOrNull(yield* store.getDeckVersion(saved.currentVersionId));
        const versions = yield* store.listVersionsForDeck(created.id);
        return { saved, version, versions };
      }),
    );

    expect(result.versions).toHaveLength(2);
    expect(result.version?.decklist.sections[0]?.entries).toEqual([
      { count: 4, name: "Exeggcute", ref: { collectorNumber: "1", setCode: "30C" } },
    ]);
  });
});

describe("addGame", () => {
  const seed = () => createDeck("Deck");

  it("detects players, derives the summary and saves the game", async () => {
    const result = await run(
      Effect.gen(function* () {
        const deck = yield* seed();
        const outcome = yield* addGame({ deckId: deck.id, localPlayerName: undefined, profiles: [], rawLog: RAW_LOG });
        const store = yield* WorkspaceStore;
        const games = yield* store.listGamesForDeck(deck.id);
        return { deck, games, outcome };
      }),
    );
    expect(result.outcome._tag).toBe("saved");
    if (result.outcome._tag !== "saved") return;
    expect(result.outcome.game.localPlayerName).toBe("me");
    expect(result.outcome.game.opponentName).toBe("Opponent");
    expect(result.outcome.game.summary.winner).toBe("self");
    expect(result.outcome.game.deckVersionId).toBe(result.deck.currentVersionId);
    expect(result.games).toHaveLength(1);
  });

  it("returns the candidate names for an ambiguous log without saving", async () => {
    const result = await run(
      Effect.gen(function* () {
        const deck = yield* seed();
        const outcome = yield* addGame({ deckId: deck.id, localPlayerName: undefined, profiles: [], rawLog: AMBIGUOUS_LOG });
        const games = yield* withStore((store) => store.listGamesForDeck(deck.id));
        return { games, outcome };
      }),
    );
    expect(result.outcome).toEqual({ _tag: "ambiguous", names: ["cdierkens", "Izunzun"] });
    expect(result.games).toHaveLength(0);
  });

  it("saves an ambiguous log once the local player is named", async () => {
    const outcome = await run(
      Effect.gen(function* () {
        const deck = yield* seed();
        return yield* addGame({ deckId: deck.id, localPlayerName: "Izunzun", profiles: [], rawLog: AMBIGUOUS_LOG });
      }),
    );
    expect(outcome._tag).toBe("saved");
    if (outcome._tag !== "saved") return;
    expect(outcome.game.localPlayerName).toBe("Izunzun");
    expect(outcome.game.opponentName).toBe("cdierkens");
  });

  it("re-asks when the named local player is not in the log", async () => {
    const outcome = await run(
      Effect.gen(function* () {
        const deck = yield* seed();
        return yield* addGame({ deckId: deck.id, localPlayerName: "nobody", profiles: [], rawLog: AMBIGUOUS_LOG });
      }),
    );
    expect(outcome._tag).toBe("ambiguous");
  });

  it("reports an unparseable log when players cannot be detected", async () => {
    const outcome = await run(
      Effect.gen(function* () {
        const deck = yield* seed();
        return yield* addGame({ deckId: deck.id, localPlayerName: undefined, profiles: [], rawLog: SINGLE_PLAYER_LOG });
      }),
    );
    expect(outcome).toEqual({ _tag: "unparseable" });
  });

  it("fails with UnmatchedBattleLogLineError for a log with unknown lines", async () => {
    const exit = await runExit(
      Effect.gen(function* () {
        const deck = yield* seed();
        return yield* addGame({ deckId: deck.id, localPlayerName: undefined, profiles: [], rawLog: "not a log" });
      }),
    );
    expect(failureTag(exit)).toBe("UnmatchedBattleLogLineError");
  });

  it("fails with WorkshopNotFoundError for a deck outside the workspace", async () => {
    const exit = await runExit(addGame({ deckId: "missing", localPlayerName: undefined, profiles: [], rawLog: RAW_LOG }));
    expect(failureTag(exit)).toBe("WorkshopNotFoundError");
  });
});

describe("addGame — Synced log records", () => {
  const KEY = battleLogKey(RAW_LOG);
  const paste = (deckId: string, rawLog = RAW_LOG) => addGame({ deckId, localPlayerName: undefined, profiles: [], rawLog });
  const trackerLog = (status: SyncedLog["status"], gameId: null | string = null): SyncedLog => ({
    appVersion: "1.4.0",
    deckHint: null,
    gameId,
    id: KEY,
    origin: "tracker",
    parseError: null,
    playerName: "me",
    preview: null,
    rawLog: status === "pending" ? RAW_LOG : null,
    receivedAt: 1,
    savedAt: 1,
    status,
    tokenId: "token-1",
  });
  const pasteOrDie = (deckId: string, rawLog = RAW_LOG, localPlayerName?: string) =>
    Effect.flatMap(addGame({ deckId, localPlayerName, profiles: [], rawLog }), (outcome) =>
      outcome._tag === "saved" ? Effect.succeed(outcome.game) : Effect.die(`expected a saved game, got ${outcome._tag}`),
    );
  const recordAndGames = (deckId: string) =>
    Effect.gen(function* () {
      const logs = yield* SyncedLogStore;
      const record = Option.getOrNull(yield* logs.get(KEY));
      const games = yield* withStore((store) => store.listGamesForDeck(deckId));
      return { games, pending: yield* logs.countPending, record };
    });

  it("records a new paste as an assigned paste record", async () => {
    const result = await run(
      Effect.gen(function* () {
        const deck = yield* createDeck("Deck");
        const outcome = yield* paste(deck.id);
        return { outcome, ...(yield* recordAndGames(deck.id)) };
      }),
    );
    expect(result.outcome._tag).toBe("saved");
    expect(result.games).toHaveLength(1);
    expect(result.record).toMatchObject({ gameId: result.games[0]?.id, origin: "paste", rawLog: null, status: "assigned" });
  });

  it.each(["pending", "dismissed"] as const)("saves the game and assigns a %s record", async (status) => {
    const result = await run(
      Effect.gen(function* () {
        const deck = yield* createDeck("Deck");
        yield* Effect.flatMap(SyncedLogStore, (logs) => logs.create(trackerLog(status)));
        const outcome = yield* paste(deck.id);
        return { outcome, ...(yield* recordAndGames(deck.id)) };
      }),
    );
    expect(result.outcome._tag).toBe("saved");
    expect(result.games).toHaveLength(1);
    expect(result.pending).toBe(0);
    expect(result.record).toMatchObject({ gameId: result.games[0]?.id, origin: "tracker", rawLog: null, status: "assigned" });
  });

  it("reports a duplicate on the existing game's deck and writes nothing", async () => {
    const result = await run(
      Effect.gen(function* () {
        const first = yield* createDeck("First");
        const second = yield* createDeck("Second");
        const original = yield* paste(first.id);
        const again = yield* paste(second.id, RAW_LOG.replace(/\n/gu, "\r\n"));
        return { again, original, ...(yield* recordAndGames(second.id)) };
      }),
    );
    expect(result.original._tag).toBe("saved");
    if (result.original._tag !== "saved") return;
    expect(result.again).toEqual({ _tag: "duplicate", deckId: result.original.game.deckId, gameId: result.original.game.id });
    expect(result.games).toHaveLength(0);
  });

  it("re-creates the game when the assigned record's game is gone", async () => {
    const result = await run(
      Effect.gen(function* () {
        const deck = yield* createDeck("Deck");
        yield* Effect.flatMap(SyncedLogStore, (logs) => logs.create(trackerLog("assigned", "game-gone")));
        const outcome = yield* paste(deck.id);
        return { outcome, ...(yield* recordAndGames(deck.id)) };
      }),
    );
    expect(result.outcome._tag).toBe("saved");
    expect(result.games).toHaveLength(1);
    expect(result.record?.gameId).toBe(result.games[0]?.id);
  });

  it("saves a paste whose filed game's deck is gone, re-pointing the record", async () => {
    const result = await run(
      Effect.gen(function* () {
        const gone = yield* createDeck("Gone");
        const deck = yield* createDeck("Deck");
        const orphan = yield* pasteOrDie(gone.id);
        yield* withStore((store) => store.deleteDeck(gone.id));
        const outcome = yield* paste(deck.id);
        return { orphan, outcome, ...(yield* recordAndGames(deck.id)) };
      }),
    );
    expect(result.outcome._tag).toBe("saved");
    expect(result.games).toHaveLength(1);
    expect(result.record?.gameId).toBe(result.games[0]?.id);
    expect(result.record?.gameId).not.toBe(result.orphan.id);
  });

  it("writes no record for an ambiguous log", async () => {
    const record = await run(
      Effect.gen(function* () {
        const deck = yield* createDeck("Deck");
        yield* addGame({ deckId: deck.id, localPlayerName: undefined, profiles: [], rawLog: AMBIGUOUS_LOG });
        const logs = yield* SyncedLogStore;
        return yield* logs.get(battleLogKey(AMBIGUOUS_LOG));
      }),
    );
    expect(Option.isNone(record)).toBe(true);
  });

  // A Game filed straight into the store, with its record pointing at it.
  const fileGame = (deckId: string, rawLog: string) =>
    Effect.gen(function* () {
      const store = yield* WorkspaceStore;
      const deck = Option.getOrThrow(yield* store.getDeck(deckId));
      const game = yield* buildGameFromLog({
        createdAt: 1,
        deck,
        deckVersionId: deck.currentVersionId,
        localPlayerName: "cdierkens",
        opponentName: "Izunzun",
        profiles: [],
        rawLog: RAW_LOG,
      });
      const filed = { ...game, rawLog };
      yield* store.saveGame(filed);
      yield* Effect.flatMap(SyncedLogStore, (logs) => logs.recordExistingGame(battleLogKey(rawLog), filed));
      return filed;
    });

  it.each([
    ["an ambiguous", AMBIGUOUS_LOG],
    ["an unparseable", SINGLE_PLAYER_LOG],
  ])("reports a duplicate for %s log already filed, before parsing it", async (_label, rawLog) => {
    const result = await run(
      Effect.gen(function* () {
        const first = yield* createDeck("First");
        const second = yield* createDeck("Second");
        const filed = yield* fileGame(first.id, rawLog);
        const outcome = yield* addGame({ deckId: second.id, localPlayerName: undefined, profiles: [], rawLog });
        return { filed, outcome };
      }),
    );
    expect(result.outcome).toEqual({ _tag: "duplicate", deckId: result.filed.deckId, gameId: result.filed.id });
  });

  it("parses as usual when the filed record's game is gone", async () => {
    const outcome = await run(
      Effect.gen(function* () {
        const deck = yield* createDeck("Deck");
        yield* Effect.flatMap(SyncedLogStore, (logs) =>
          logs.create({ ...trackerLog("assigned", "game-gone"), id: battleLogKey(AMBIGUOUS_LOG) }),
        );
        return yield* addGame({ deckId: deck.id, localPlayerName: undefined, profiles: [], rawLog: AMBIGUOUS_LOG });
      }),
    );
    expect(outcome._tag).toBe("ambiguous");
  });

  const withPasteResults = (results: readonly SyncedLogPasteResult[]) =>
    Effect.gen(function* () {
      const logs = yield* SyncedLogStore;
      let call = 0;
      const pasteAssign: typeof logs.pasteAssign = (logKey, game, meta) => {
        const scripted = results[call];
        call += 1;
        return scripted === undefined ? logs.pasteAssign(logKey, game, meta) : Effect.succeed(scripted);
      };
      return { ...logs, pasteAssign };
    });

  const pasteWith = (results: readonly SyncedLogPasteResult[]) =>
    Effect.gen(function* () {
      const deck = yield* createDeck("Deck");
      const logs = yield* withPasteResults(results);
      return yield* paste(deck.id).pipe(Effect.provideService(SyncedLogStore, logs));
    });

  it("fails with WorkshopNotFoundError when the deck is deleted before the write", async () => {
    expect(failureTag(await runExit(pasteWith([{ _tag: "deck-missing" }])))).toBe("WorkshopNotFoundError");
  });

  it("retries a duplicate whose game vanished before it could be read", async () => {
    const outcome = await run(pasteWith([{ _tag: "duplicate", gameId: "ghost" }]));
    expect(outcome._tag).toBe("saved");
  });

  it("retries a duplicate whose game's deck is gone", async () => {
    const outcome = await run(
      Effect.gen(function* () {
        const gone = yield* createDeck("Gone");
        const orphan = yield* pasteOrDie(gone.id, AMBIGUOUS_LOG, "cdierkens");
        yield* withStore((store) => store.deleteDeck(gone.id));
        return yield* pasteWith([{ _tag: "duplicate", gameId: orphan.id }]);
      }),
    );
    expect(outcome._tag).toBe("saved");
  });

  it("fails with SyncedLogStoreError when the duplicate's game keeps vanishing", async () => {
    const ghost = { _tag: "duplicate", gameId: "ghost" } as const;
    expect(failureTag(await runExit(pasteWith([ghost, ghost])))).toBe("SyncedLogStoreError");
  });
});

describe("buildGameFromLog", () => {
  const deck: Deck = {
    archetype: null,
    createdAt: 1,
    currentVersionId: "version-current",
    format: "TEF-30C",
    id: "deck-1",
    name: "Deck",
    notes: "",
    parentDeckId: null,
    ruleset: { id: "standard", label: "Standard" },
    updatedAt: 1,
  };

  it("builds a game on the given version, date and side without saving it", async () => {
    const result = await run(
      Effect.gen(function* () {
        const game = yield* buildGameFromLog({
          createdAt: 1_234,
          deck,
          deckVersionId: "version-old",
          localPlayerName: "me",
          opponentName: "Opponent",
          profiles: [],
          rawLog: RAW_LOG,
        });
        const games = yield* withStore((store) => store.listGamesForDeck(deck.id));
        return { game, games };
      }),
    );
    expect(result.game).toMatchObject({
      createdAt: 1_234,
      deckId: "deck-1",
      deckVersionId: "version-old",
      localPlayerName: "me",
      opponentArchetype: null,
      opponentName: "Opponent",
      rawLog: RAW_LOG,
    });
    expect(result.game.summary.winner).toBe("self");
    expect(result.game.id.startsWith("game-")).toBe(true);
    expect(result.games).toHaveLength(0);
  });

  it("fails with UnmatchedBattleLogLineError for an unreadable log", async () => {
    const exit = await runExit(
      buildGameFromLog({
        createdAt: 1,
        deck,
        deckVersionId: "v",
        localPlayerName: "me",
        opponentName: "Opponent",
        profiles: [],
        rawLog: "not a log",
      }),
    );
    expect(failureTag(exit)).toBe("UnmatchedBattleLogLineError");
  });
});

describe("confirmOpponentArchetype", () => {
  const savedGame = Effect.gen(function* () {
    const deck = yield* createDeck("Deck");
    const outcome = yield* addGame({ deckId: deck.id, localPlayerName: undefined, profiles: [], rawLog: RAW_LOG });
    return outcome._tag === "saved" ? outcome.game : yield* Effect.die("expected a saved game");
  });

  it("pins the confirmed archetype and clears it for unknown", async () => {
    const result = await run(
      Effect.gen(function* () {
        const game = yield* savedGame;
        const pinned = yield* confirmOpponentArchetype(game.deckId, game.id, "Charizard ex");
        const cleared = yield* confirmOpponentArchetype(game.deckId, game.id, "unknown");
        return { cleared, pinned };
      }),
    );
    expect(result.pinned.opponentArchetype).toBe("Charizard ex");
    expect(result.cleared.opponentArchetype).toBeNull();
  });

  it("fails with WorkshopNotFoundError for a game outside the workspace", async () => {
    const exit = await runExit(confirmOpponentArchetype("deck", "missing", "x"));
    expect(failureTag(exit)).toBe("WorkshopNotFoundError");
  });

  it("refuses a game that belongs to an unrelated deck", async () => {
    const exit = await runExit(
      Effect.gen(function* () {
        const game = yield* savedGame;
        const other = yield* createDeck("Other");
        return yield* confirmOpponentArchetype(other.id, game.id, "Charizard ex");
      }),
    );
    expect(failureTag(exit)).toBe("WorkshopNotFoundError");
  });

  it("accepts a game from a deck in the same lineage", async () => {
    const result = await run(
      Effect.gen(function* () {
        const game = yield* savedGame;
        const store = yield* WorkspaceStore;
        const parent = yield* store.getDeck(game.deckId);
        if (Option.isNone(parent)) return yield* Effect.die("expected parent");
        const child: Deck = { ...parent.value, id: "child", name: "Child", parentDeckId: parent.value.id };
        yield* store.saveDeck(child);
        return yield* confirmOpponentArchetype(child.id, game.id, "Charizard ex");
      }),
    );
    expect(result.opponentArchetype).toBe("Charizard ex");
  });
});

describe("deleteDeck / deleteGame", () => {
  it("removes the deck with its versions and games", async () => {
    const result = await run(
      Effect.gen(function* () {
        const deck = yield* createDeck("Deck");
        yield* addGame({ deckId: deck.id, localPlayerName: undefined, profiles: [], rawLog: RAW_LOG });
        yield* deleteDeck(deck.id);
        const store = yield* WorkspaceStore;
        const [remaining, versions, games] = yield* Effect.all([
          store.getDeck(deck.id),
          store.listVersionsForDeck(deck.id),
          store.listGamesForDeck(deck.id),
        ]);
        return { games, remaining: Option.isNone(remaining), versions };
      }),
    );
    expect(result).toEqual({ games: [], remaining: true, versions: [] });
  });

  it("deletes the deck doc before listing its games and versions", async () => {
    const calls = await run(
      Effect.gen(function* () {
        const deck = yield* createDeck("Deck");
        const store = yield* WorkspaceStore;
        const log: string[] = [];
        const record = <A, E>(name: string, effect: Effect.Effect<A, E>) =>
          Effect.zipRight(Effect.sync(() => void log.push(name)), effect);
        yield* deleteDeck(deck.id).pipe(
          Effect.provideService(WorkspaceStore, {
            ...store,
            deleteDeck: (id) => record("deleteDeck", store.deleteDeck(id)),
            listGamesForDeck: (id) => record("listGames", store.listGamesForDeck(id)),
            listVersionsForDeck: (id) => record("listVersions", store.listVersionsForDeck(id)),
          }),
        );
        return log;
      }),
    );
    expect(calls[0]).toBe("deleteDeck");
    expect([...calls].sort()).toEqual(["deleteDeck", "listGames", "listVersions"]);
  });

  it("removes a single game", async () => {
    const games = await run(
      Effect.gen(function* () {
        const deck = yield* createDeck("Deck");
        const outcome = yield* addGame({ deckId: deck.id, localPlayerName: undefined, profiles: [], rawLog: RAW_LOG });
        if (outcome._tag === "saved") yield* deleteGame(deck.id, outcome.game.id);
        return yield* withStore((store) => store.listGamesForDeck(deck.id));
      }),
    );
    expect(games).toHaveLength(0);
  });

  it("refuses to delete a game from another deck's page", async () => {
    const exit = await runExit(
      Effect.gen(function* () {
        const deck = yield* createDeck("Deck");
        const other = yield* createDeck("Other");
        const outcome = yield* addGame({ deckId: deck.id, localPlayerName: undefined, profiles: [], rawLog: RAW_LOG });
        if (outcome._tag !== "saved") return yield* Effect.die("expected a saved game");
        return yield* deleteGame(other.id, outcome.game.id);
      }),
    );
    expect(failureTag(exit)).toBe("WorkshopNotFoundError");
  });
});

describe("deleteDeck / deleteGame — Synced log records", () => {
  const recordFor = (rawLog: string) =>
    Effect.flatMap(SyncedLogStore, (logs) => logs.get(battleLogKey(rawLog))).pipe(Effect.map(Option.getOrNull));
  const pasteSaved = (deckId: string, rawLog: string, localPlayerName?: string) =>
    Effect.flatMap(addGame({ deckId, localPlayerName, profiles: [], rawLog }), (outcome) =>
      outcome._tag === "saved" ? Effect.succeed(outcome.game) : Effect.die(`expected a saved game, got ${outcome._tag}`),
    );

  it("dismisses a deleted game's record, so a re-paste recreates the game", async () => {
    const result = await run(
      Effect.gen(function* () {
        const deck = yield* createDeck("Deck");
        const game = yield* pasteSaved(deck.id, RAW_LOG);
        yield* deleteGame(deck.id, game.id);
        const afterDelete = yield* recordFor(RAW_LOG);
        const again = yield* addGame({ deckId: deck.id, localPlayerName: undefined, profiles: [], rawLog: RAW_LOG });
        const afterPaste = yield* recordFor(RAW_LOG);
        return { afterDelete, afterPaste, again };
      }),
    );
    expect(result.afterDelete).toMatchObject({ gameId: null, rawLog: null, status: "dismissed" });
    expect(result.again._tag).toBe("saved");
    if (result.again._tag !== "saved") return;
    expect(result.afterPaste).toMatchObject({ gameId: result.again.game.id, status: "assigned" });
  });

  it("dismisses the record of every game on a deleted deck", async () => {
    const records = await run(
      Effect.gen(function* () {
        const deck = yield* createDeck("Deck");
        yield* pasteSaved(deck.id, RAW_LOG);
        yield* pasteSaved(deck.id, AMBIGUOUS_LOG, "cdierkens");
        yield* deleteDeck(deck.id);
        return yield* Effect.all([recordFor(RAW_LOG), recordFor(AMBIGUOUS_LOG)]);
      }),
    );
    for (const record of records) expect(record).toMatchObject({ gameId: null, rawLog: null, status: "dismissed" });
  });

  it("deletes a game that has no record", async () => {
    const games = await run(
      Effect.gen(function* () {
        const deck = yield* createDeck("Deck");
        const game = yield* buildGameFromLog({
          createdAt: 1,
          deck,
          deckVersionId: deck.currentVersionId,
          localPlayerName: "me",
          opponentName: "Opponent",
          profiles: [],
          rawLog: RAW_LOG,
        });
        yield* withStore((store) => store.saveGame(game));
        yield* deleteGame(deck.id, game.id);
        return yield* withStore((store) => store.listGamesForDeck(deck.id));
      }),
    );
    expect(games).toHaveLength(0);
  });

  const failingDismissal = Effect.map(SyncedLogStore, (logs) => ({
    ...logs,
    dismissAssigned: () => Effect.fail(new SyncedLogStoreError({ message: "down" })),
  }));

  it("deletes the game when its record can't be dismissed", async () => {
    const games = await run(
      Effect.gen(function* () {
        const deck = yield* createDeck("Deck");
        const game = yield* pasteSaved(deck.id, RAW_LOG);
        yield* deleteGame(deck.id, game.id).pipe(Effect.provideService(SyncedLogStore, yield* failingDismissal));
        return yield* withStore((store) => store.listGamesForDeck(deck.id));
      }),
    );
    expect(games).toHaveLength(0);
  });

  it("deletes every game and version of a deck when dismissals fail", async () => {
    const result = await run(
      Effect.gen(function* () {
        const deck = yield* createDeck("Deck");
        yield* pasteSaved(deck.id, RAW_LOG);
        yield* pasteSaved(deck.id, AMBIGUOUS_LOG, "cdierkens");
        yield* deleteDeck(deck.id).pipe(Effect.provideService(SyncedLogStore, yield* failingDismissal));
        return yield* withStore((store) =>
          Effect.all([store.listGamesForDeck(deck.id), store.listVersionsForDeck(deck.id)]),
        );
      }),
    );
    expect(result).toEqual([[], []]);
  });

  it("deletes the rest of a deck when one game delete fails, then reports the failure", async () => {
    const result = await run(
      Effect.gen(function* () {
        const deck = yield* createDeck("Deck");
        const broken = yield* pasteSaved(deck.id, RAW_LOG);
        yield* pasteSaved(deck.id, AMBIGUOUS_LOG, "cdierkens");
        const store = yield* WorkspaceStore;
        const exit = yield* Effect.exit(
          deleteDeck(deck.id).pipe(
            Effect.provideService(WorkspaceStore, {
              ...store,
              deleteGame: (id) =>
                id === broken.id ? Effect.fail(new WorkspaceStoreError({ message: "down" })) : store.deleteGame(id),
            }),
          ),
        );
        const [games, versions] = yield* Effect.all([store.listGamesForDeck(deck.id), store.listVersionsForDeck(deck.id)]);
        return { failure: failureTag(exit), games: games.map((game) => game.id), versions };
      }),
    );
    expect(result).toMatchObject({ failure: "WorkspaceStoreError", versions: [] });
    expect(result.games).toHaveLength(1);
  });
});

describe("exportBundle", () => {
  it("collects every deck with its versions and games", async () => {
    const bundle = await run(
      Effect.gen(function* () {
        const a = yield* createDeck("A");
        yield* createDeck("B");
        yield* addGame({ deckId: a.id, localPlayerName: undefined, profiles: [], rawLog: RAW_LOG });
        return yield* exportBundle;
      }),
    );
    expect(bundle.version).toBe(3);
    expect(bundle.decks.map((deck: Deck) => deck.name).sort()).toEqual(["A", "B"]);
    expect(bundle.versions).toHaveLength(2);
    expect(bundle.games).toHaveLength(1);
  });
});
