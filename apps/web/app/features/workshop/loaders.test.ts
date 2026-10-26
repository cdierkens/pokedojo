import type { Deck, DeckVersion, FormatWindowDoc, Game, SyncedLog } from "@pokedojo/types";

import { FirestoreUnknownError, InMemoryFormatWindowQueriesLayer } from "@pokedojo/db";
import { InMemorySyncedLogStoreLayer, InMemoryWorkspaceStoreLayer, SyncedLogStore, SyncedLogStoreError, WorkspaceStore } from "@pokedojo/logic";
import { Effect, Layer, Logger, LogLevel, Option } from "effect";
import { describe, expect, it } from "vitest";

import { countInbox, loadCurrentFormatWindow, loadDeckDetail, loadDecks, loadGameReview } from "./loaders";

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

const emptySummary: Game["summary"] = {
  firstKnockoutBy: null,
  knockoutsByPlayer: { opponent: 0, self: 0 },
  prizesByPlayer: { opponent: 0, self: 0 },
  totalEntries: 0,
  turnCount: 0,
  winner: null,
};

const root: Deck = {
  archetype: null,
  createdAt: 1,
  currentVersionId: "version-root",
  format: "TEF-30C",
  id: "root",
  name: "Root",
  notes: "",
  parentDeckId: null,
  ruleset: { id: "standard", label: "Standard" },
  updatedAt: 1,
};
const child: Deck = { ...root, currentVersionId: "version-child", id: "child", name: "Child", parentDeckId: "root", updatedAt: 2 };
const unrelated: Deck = { ...root, currentVersionId: "version-x", id: "unrelated", name: "Unrelated", updatedAt: 3 };

const rootVersion: DeckVersion = {
  changeNote: "",
  createdAt: 1,
  deckId: "root",
  decklist: { sections: [] },
  id: "version-root",
};

const game = (id: string, deckId: string, createdAt: number): Game => ({
  createdAt,
  deckId,
  deckVersionId: `version-${deckId}`,
  id,
  localPlayerName: null,
  opponentArchetype: null,
  opponentArchetypeDetected: null,
  opponentName: "stale",
  rawLog: RAW_LOG,
  summary: emptySummary,
});

const seeded = Effect.gen(function* () {
  const store = yield* WorkspaceStore;
  yield* Effect.all([
    store.saveDeck(root),
    store.saveDeck(child),
    store.saveDeck(unrelated),
    store.saveDeckVersion(rootVersion),
    store.saveGame(game("g-root", "root", 10)),
    store.saveGame(game("g-child", "child", 20)),
    store.saveGame(game("g-unrelated", "unrelated", 30)),
  ]);
});

const run = <A, E>(program: Effect.Effect<A, E, WorkspaceStore>) =>
  Effect.runPromise(seeded.pipe(Effect.andThen(program), Effect.provide(InMemoryWorkspaceStoreLayer)));

const WINDOW: FormatWindowDoc = {
  fetchedAt: "2026-10-22T00:00:00.000Z",
  label: "TEF-30C",
  ruleset: { id: "standard", label: "Standard" },
  sourceUrl: "https://limitlesstcg.com/decks",
};

describe("loadCurrentFormatWindow", () => {
  it("returns the current window and its status", async () => {
    const result = await Effect.runPromise(
      loadCurrentFormatWindow(new Date("2026-10-24T00:00:00.000Z")).pipe(
        Effect.provide(InMemoryFormatWindowQueriesLayer(() => Effect.succeed(Option.some(WINDOW)))),
      ),
    );
    expect(result).toEqual({ status: "available", window: WINDOW });
  });

  it("returns missing when the document is absent", async () => {
    const result = await Effect.runPromise(
      loadCurrentFormatWindow(new Date("2026-10-24T00:00:00.000Z")).pipe(
        Effect.provide(InMemoryFormatWindowQueriesLayer()),
      ),
    );
    expect(result).toEqual({ status: "missing", window: null });
  });

  it("degrades to missing and warns when the query fails", async () => {
    const logs: string[] = [];
    const logger = Logger.make(({ logLevel, message }) => {
      if (logLevel._tag === "Warning") logs.push(String(message));
    });
    const result = await Effect.runPromise(
      loadCurrentFormatWindow(new Date("2026-10-24T00:00:00.000Z")).pipe(
        Effect.provide(InMemoryFormatWindowQueriesLayer(() =>
          Effect.fail(new FirestoreUnknownError("formatWindow.getCurrent", new Error("down"))),
        )),
        Logger.withMinimumLogLevel(LogLevel.Warning),
        Effect.provide(Logger.replace(Logger.defaultLogger, logger)),
      ),
    );
    expect(result).toEqual({ status: "missing", window: null });
    expect(logs.some((line) => line.includes("current format window unavailable"))).toBe(true);
  });

  it("keeps a stale window selectable", async () => {
    const result = await Effect.runPromise(
      loadCurrentFormatWindow(new Date("2026-11-10T00:00:00.000Z")).pipe(
        Effect.provide(InMemoryFormatWindowQueriesLayer(() => Effect.succeed(Option.some(WINDOW)))),
      ),
    );
    expect(result).toEqual({ status: "stale", window: WINDOW });
  });
});

describe("loadDecks", () => {
  it("lists every deck, newest first", async () => {
    const decks = await run(loadDecks);
    expect(decks.map((deck) => deck.id)).toEqual(["unrelated", "child", "root"]);
  });

  it("is empty for a fresh workspace", async () => {
    const decks = await Effect.runPromise(loadDecks.pipe(Effect.provide(InMemoryWorkspaceStoreLayer)));
    expect(decks).toEqual([]);
  });
});

describe("loadDeckDetail", () => {
  it("returns null for an unknown deck", async () => {
    expect(await run(loadDeckDetail("nope", []))).toBeNull();
  });

  it("returns the deck, its current version and games across its lineage only", async () => {
    const detail = await run(loadDeckDetail("root", []));
    expect(detail?.deck.id).toBe("root");
    expect(detail?.currentVersion?.id).toBe("version-root");
    expect(detail?.allDecks).toHaveLength(3);
    expect(detail?.games.map((entry) => entry.id).sort()).toEqual(["g-child", "g-root"]);
  });

  it("returns a null current version when the version doc is missing", async () => {
    const detail = await run(loadDeckDetail("child", []));
    expect(detail?.currentVersion).toBeNull();
  });

  it("leaves settled games alone and keeps a user-confirmed archetype", async () => {
    const settled = game("g-settled", "root", 40);
    const confirmed: Game = {
      ...settled,
      localPlayerName: "me",
      opponentArchetype: "confirmed",
      opponentName: "custom",
      summary: { ...emptySummary, winner: "opponent" },
    };
    const detail = await run(
      WorkspaceStore.pipe(
        Effect.flatMap((store) => store.saveGame(confirmed)),
        Effect.andThen(loadDeckDetail("root", [])),
      ),
    );
    const found = detail?.games.find((entry) => entry.id === "g-settled");
    expect(found).toEqual(confirmed);
  });

  it("re-derives stored game summaries without writing back", async () => {
    const detail = await run(
      loadDeckDetail("root", []).pipe(
        Effect.flatMap((loaded) =>
          WorkspaceStore.pipe(
            Effect.flatMap((store) => store.getGame("g-root")),
            Effect.map((storedOpt) => ({ loaded, storedOpt })),
          ),
        ),
      ),
    );
    const refreshed = detail.loaded?.games.find((entry) => entry.id === "g-root");
    expect(refreshed?.opponentName).toBe("Opponent");
    expect(refreshed?.summary.winner).toBe("self");
    expect(detail.storedOpt._tag).toBe("Some");
    if (detail.storedOpt._tag === "Some") expect(detail.storedOpt.value.opponentName).toBe("stale");
  });
});

describe("loadGameReview", () => {
  it("returns null when the game or the deck is missing", async () => {
    expect(await run(loadGameReview("root", "nope"))).toBeNull();
    expect(await run(loadGameReview("nope", "g-root"))).toBeNull();
  });

  it("returns the deck, the refreshed game and its parsed log", async () => {
    const review = await run(loadGameReview("root", "g-root"));
    expect(review?.deck.id).toBe("root");
    expect(review?.game.localPlayerName).toBe("me");
    expect(review?.game.summary.winner).toBe("self");
    expect(review?.battleLog.phases.length).toBeGreaterThan(0);
  });
});

const pendingLog = (id: string, status: SyncedLog["status"] = "pending"): SyncedLog => ({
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
  status,
  tokenId: null,
});

describe("countInbox", () => {
  const seededLogs = Effect.runSync(
    Effect.gen(function* () {
      const store = yield* SyncedLogStore;
      yield* store.create(pendingLog("a".repeat(64)));
      yield* store.create(pendingLog("b".repeat(64)));
      yield* store.save(pendingLog("c".repeat(64), "dismissed"));
      return store;
    }).pipe(Effect.provide(InMemorySyncedLogStoreLayer.pipe(Layer.provide(InMemoryWorkspaceStoreLayer)))),
  );

  it("counts pending logs", async () => {
    expect(await Effect.runPromise(countInbox(Layer.succeed(SyncedLogStore, seededLogs)))).toBe(2);
  });

  it("answers 0 when the store can't be reached", async () => {
    const down = Layer.fail(new SyncedLogStoreError({ message: "firestore down" }));
    expect(await Effect.runPromise(countInbox(down))).toBe(0);
  });

  it("answers 0 when the count fails", async () => {
    const failing = Layer.succeed(SyncedLogStore, {
      ...seededLogs,
      countPending: Effect.fail(new SyncedLogStoreError({ message: "query failed" })),
    });
    expect(await Effect.runPromise(countInbox(failing))).toBe(0);
  });
});
