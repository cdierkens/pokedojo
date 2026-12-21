import type { Deck, Game, SyncedLog } from "@pokedojo/types";

import { battleLogKey } from "@pokedojo/db";
import {
  InMemorySyncedLogStoreLayer,
  InMemoryWorkspaceStoreLayer,
  SyncedLogStore,
  SyncedLogStoreError,
  WorkspaceStore,
} from "@pokedojo/logic";
import { Effect, Exit, Layer, Option } from "effect";
import { describe, expect, it } from "vitest";

import { importBundleEffect } from "./import-bundle";

const CURRENT_DECK: Deck = {
  archetype: null,
  createdAt: 100,
  currentVersionId: "v1",
  format: "TEF-30C",
  id: "deck-1",
  name: "Test deck",
  notes: "",
  parentDeckId: null,
  ruleset: { id: "standard", label: "Standard" },
  updatedAt: 100,
};

const LEGACY_DECK = {
  archetype: null,
  createdAt: 100,
  currentVersionId: "v1",
  format: "standard",
  id: "deck-1",
  name: "Test deck",
  notes: "",
  parentDeckId: null,
  updatedAt: 100,
};

const LEGACY_BUNDLE = {
  decks: [LEGACY_DECK],
  exportedAt: 100,
  games: [],
  version: 2,
  versions: [
    {
      changeNote: null,
      createdAt: 100,
      deckId: "deck-1",
      decklistText: "Pokémon: 1\n1 Slowking SCR 58\n",
      id: "v1",
    },
  ],
};

const MODERN_BUNDLE = {
  decks: [CURRENT_DECK],
  exportedAt: 100,
  games: [],
  version: 3,
  versions: [
    {
      changeNote: null,
      createdAt: 100,
      deckId: "deck-1",
      decklist: {
        sections: [
          {
            entries: [
              { count: 1, name: "Slowking", ref: { collectorNumber: "58", setCode: "SCR" } },
            ],
            type: "Pokémon",
          },
        ],
      },
      id: "v1",
    },
  ],
};

const Stores = InMemorySyncedLogStoreLayer.pipe(Layer.provideMerge(InMemoryWorkspaceStoreLayer));

const RAW_LOG = "Setup\nme played Slowpoke to the Active Spot.\n";

const GAME: Game = {
  createdAt: 200,
  deckId: "deck-1",
  deckVersionId: "v1",
  id: "game-1",
  localPlayerName: "me",
  opponentArchetype: null,
  opponentArchetypeDetected: null,
  opponentName: "Opponent",
  rawLog: RAW_LOG,
  summary: {
    firstKnockoutBy: null,
    knockoutsByPlayer: { opponent: 0, self: 0 },
    prizesByPlayer: { opponent: 0, self: 0 },
    totalEntries: 0,
    turnCount: 0,
    winner: null,
  },
};

function runImportRejected(raw: unknown) {
  return Effect.runPromise(
    Effect.gen(function* () {
      const outcome = yield* Effect.either(importBundleEffect(raw));
      const store = yield* WorkspaceStore;
      return { decks: yield* store.listDecks, outcome };
    }).pipe(Effect.provide(Stores)),
  );
}

function runImportWithRead(raw: unknown) {
  return Effect.runPromise(
    Effect.gen(function* () {
      const result = yield* importBundleEffect(raw);
      const store = yield* WorkspaceStore;
      const [version, deck] = yield* Effect.all(
        [store.getDeckVersion("v1"), store.getDeck("deck-1")],
        { concurrency: "unbounded" },
      );
      return { deck, result, version };
    }).pipe(Effect.provide(Stores)),
  );
}

describe("importBundleEffect", () => {
  it("imports a legacy bundle by migrating decklistText and the old format enum", async () => {
    const { deck, result, version } = await runImportWithRead(LEGACY_BUNDLE);
    expect(result).toEqual({ decks: 1, duplicates: 0, games: 0, orphaned: 0, versions: 1 });

    expect(Option.isSome(deck)).toBe(true);
    if (Option.isSome(deck)) {
      expect(deck.value.ruleset).toEqual({ id: "standard", label: "Standard" });
      expect(deck.value.format).toBeNull();
    }

    expect(Option.isSome(version)).toBe(true);
    if (Option.isSome(version)) {
      expect(version.value.decklist).toEqual({
        sections: [
          {
            entries: [
              { count: 1, name: "Slowking", ref: { collectorNumber: "58", setCode: "SCR" } },
            ],
            type: "Pokémon",
          },
        ],
      });
    }
  });

  it("imports a v3 bundle unchanged", async () => {
    const { deck, result, version } = await runImportWithRead(MODERN_BUNDLE);
    expect(result).toEqual({ decks: 1, duplicates: 0, games: 0, orphaned: 0, versions: 1 });

    expect(Option.isSome(deck)).toBe(true);
    if (Option.isSome(deck)) expect(deck.value).toEqual(CURRENT_DECK);

    expect(Option.isSome(version)).toBe(true);
    if (Option.isSome(version)) {
      expect(version.value.decklist).toEqual(MODERN_BUNDLE.versions[0].decklist);
    }
  });

  it("migrates clean 30C legacy decklistText and preserves the card", async () => {
    const bundle = {
      ...LEGACY_BUNDLE,
      versions: [
        {
          ...LEGACY_BUNDLE.versions[0],
          decklistText: "Pokémon: 4\n4 Exeggcute 30C 1",
        },
      ],
    };
    const { version } = await runImportWithRead(bundle);

    expect(Option.isSome(version)).toBe(true);
    if (Option.isSome(version)) {
      expect(version.value.decklist.sections).toEqual([
        {
          entries: [{ count: 4, name: "Exeggcute", ref: { collectorNumber: "1", setCode: "30C" } }],
          type: "Pokémon",
        },
      ]);
    }
  });

  it("rejects malformed legacy decklistText with DeckVersionMigrationError and writes nothing", async () => {
    const bundle = {
      ...LEGACY_BUNDLE,
      versions: [
        {
          ...LEGACY_BUNDLE.versions[0],
          decklistText: "Pokémon: 2\n2 Boss's Orders PAL",
        },
      ],
    };
    const { decks, outcome } = await runImportRejected(bundle);

    expect(outcome._tag).toBe("Left");
    if (outcome._tag === "Left") {
      expect(outcome.left._tag).toBe("DeckVersionMigrationError");
      if (outcome.left._tag === "DeckVersionMigrationError") {
        expect(outcome.left.message).toContain("Line 2");
        expect(outcome.left.message).toContain("2 Boss's Orders PAL");
      }
    }
    expect(decks).toEqual([]);
  });

  it("rejects a v3 bundle carrying a legacy-shaped deck before writing anything", async () => {
    const bad = { ...MODERN_BUNDLE, decks: [LEGACY_DECK] };
    const { decks, outcome } = await runImportRejected(bad);
    expect(outcome._tag).toBe("Left");
    expect(decks).toEqual([]);
  });

  it("normalizes an open ruleset id and label on v3 import", async () => {
    const openDeck: Deck = {
      ...CURRENT_DECK,
      format: null,
      ruleset: { id: "TRIAL:X", label: " Trial X " },
    };
    const { deck, result } = await runImportWithRead({ ...MODERN_BUNDLE, decks: [openDeck] });
    expect(result.decks).toBe(1);
    expect(Option.isSome(deck)).toBe(true);
    if (Option.isSome(deck)) {
      expect(deck.value.ruleset).toEqual({ id: "trial:x", label: "Trial X" });
      expect(deck.value.format).toBeNull();
    }
  });

  it.each([
    [
      "a window on a known non-Standard ruleset",
      {
        ...CURRENT_DECK,
        format: "TEF-30C",
        ruleset: { id: "expanded", label: "Expanded" },
      },
    ],
    [
      "an open ruleset without a display name",
      {
        ...CURRENT_DECK,
        format: null,
        ruleset: { id: "trial", label: null },
      },
    ],
  ])("rejects a v3 deck with %s before writing anything", async (_label, badDeck) => {
    const { decks, outcome } = await runImportRejected({ ...MODERN_BUNDLE, decks: [badDeck] });
    expect(outcome._tag).toBe("Left");
    expect(decks).toEqual([]);
  });
});
describe("importBundleEffect — Synced log records", () => {
  const BUNDLE = { ...MODERN_BUNDLE, games: [GAME] };
  const recordAfter = (setup: Effect.Effect<unknown, unknown, SyncedLogStore>, imports: number) =>
    Effect.runPromise(
      Effect.gen(function* () {
        yield* setup;
        for (let i = 0; i < imports; i += 1) yield* importBundleEffect(BUNDLE);
        const logs = yield* SyncedLogStore;
        return Option.getOrNull(yield* logs.get(battleLogKey(RAW_LOG)));
      }).pipe(Effect.provide(Stores)),
    );

  it("records each imported game as an assigned paste record, once across re-imports", async () => {
    expect(await recordAfter(Effect.void, 2)).toMatchObject({
      gameId: "game-1",
      origin: "paste",
      rawLog: null,
      status: "assigned",
    });
  });

  it("assigns a pending record for an imported game's log, taking it out of the Inbox", async () => {
    const pending: SyncedLog = {
      appVersion: "1.4.0",
      deckHint: null,
      gameId: null,
      id: battleLogKey(RAW_LOG),
      origin: "tracker",
      parseError: null,
      playerName: "me",
      preview: null,
      rawLog: RAW_LOG,
      receivedAt: 1,
      savedAt: 1,
      status: "pending",
      tokenId: "token-1",
    };
    const record = await recordAfter(Effect.flatMap(SyncedLogStore, (logs) => logs.create(pending)), 1);
    expect(record).toMatchObject({ gameId: "game-1", origin: "tracker", rawLog: null, status: "assigned" });
  });
});

describe("importBundleEffect — duplicate logs", () => {
  const KEY = battleLogKey(RAW_LOG);
  const assignedTo = (gameId: string): SyncedLog => ({
    appVersion: null,
    deckHint: null,
    gameId,
    id: KEY,
    origin: "paste",
    parseError: null,
    playerName: null,
    preview: null,
    rawLog: null,
    receivedAt: 1,
    savedAt: 1,
    status: "assigned",
    tokenId: null,
  });
  const importAndRead = (bundle: unknown, setup: Effect.Effect<unknown, unknown, SyncedLogStore | WorkspaceStore>) =>
    Effect.runPromise(
      Effect.gen(function* () {
        yield* setup;
        const summary = yield* importBundleEffect(bundle);
        const store = yield* WorkspaceStore;
        const logs = yield* SyncedLogStore;
        const games = (yield* store.listGamesForDeck("deck-1")).map((game) => game.id).sort();
        return { games, record: Option.getOrNull(yield* logs.get(KEY)), summary };
      }).pipe(Effect.provide(Stores)),
    );

  it("writes no game for a log already assigned to another live game, and counts it", async () => {
    const out = await importAndRead(
      { ...MODERN_BUNDLE, games: [GAME] },
      Effect.gen(function* () {
        const store = yield* WorkspaceStore;
        yield* store.saveDeck(CURRENT_DECK);
        yield* store.saveGame({ ...GAME, id: "game-live" });
        yield* Effect.flatMap(SyncedLogStore, (logs) => logs.create(assignedTo("game-live")));
      }),
    );
    expect(out.summary).toMatchObject({ duplicates: 1, games: 0 });
    expect(out.games).toEqual(["game-live"]);
    expect(out.record?.gameId).toBe("game-live");
  });

  it("keeps only the first of two games with the same log in one bundle", async () => {
    const out = await importAndRead({ ...MODERN_BUNDLE, games: [GAME, { ...GAME, id: "game-2" }] }, Effect.void);
    expect(out.summary).toMatchObject({ duplicates: 1, games: 1 });
    expect(out.games).toEqual(["game-1"]);
    expect(out.record?.gameId).toBe("game-1");
  });

  it("writes no game whose deck is in neither the bundle nor the workspace, and counts it as orphaned", async () => {
    const out = await importAndRead({ ...MODERN_BUNDLE, games: [{ ...GAME, deckId: "deck-gone" }] }, Effect.void);
    expect(out.summary).toMatchObject({ duplicates: 0, games: 0, orphaned: 1 });
    expect(out.record).toBeNull();
  });

  it("keeps the oldest of two games with the same log even when the newer comes first", async () => {
    const out = await importAndRead(
      { ...MODERN_BUNDLE, games: [{ ...GAME, createdAt: 900, id: "game-0-newer" }, GAME] },
      Effect.void,
    );
    expect(out.summary).toMatchObject({ duplicates: 1, games: 1 });
    expect(out.games).toEqual(["game-1"]);
    expect(out.record?.gameId).toBe("game-1");
  });

  it("heals a record whose game is gone", async () => {
    const out = await importAndRead(
      { ...MODERN_BUNDLE, games: [GAME] },
      Effect.flatMap(SyncedLogStore, (logs) => logs.create(assignedTo("game-gone"))),
    );
    expect(out.summary).toMatchObject({ duplicates: 0, games: 1 });
    expect(out.games).toEqual(["game-1"]);
    expect(out.record?.gameId).toBe("game-1");
  });

  it("stops at a failing record write, leaving earlier games imported and the failed one unwritten", async () => {
    const out = await Effect.runPromise(
      Effect.gen(function* () {
        const logs = yield* SyncedLogStore;
        let calls = 0;
        const importAssign: typeof logs.importAssign = (logKey, game) => {
          calls += 1;
          return calls === 2 ? Effect.fail(new SyncedLogStoreError({ message: "down" })) : logs.importAssign(logKey, game);
        };
        const bundle = { ...MODERN_BUNDLE, games: [GAME, { ...GAME, id: "game-2", rawLog: `${RAW_LOG}Turn 1\n` }] };
        const exit = yield* Effect.exit(
          importBundleEffect(bundle).pipe(Effect.provideService(SyncedLogStore, { ...logs, importAssign })),
        );
        const games = yield* Effect.flatMap(WorkspaceStore, (store) => store.listGamesForDeck("deck-1"));
        return { exit, games: games.map((game) => game.id) };
      }).pipe(Effect.provide(Stores)),
    );
    expect(Exit.isFailure(out.exit)).toBe(true);
    expect(out.games).toEqual(["game-1"]);
  });
});
