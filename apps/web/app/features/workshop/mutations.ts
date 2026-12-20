import type {
  ArchetypeDetectionProfile,
  DeckMetadata,
  FormatNotAllowedError,
  InvalidFormatWindowError,
  InvalidRulesetError,
  RulesetWriteInput,
  UnmatchedBattleLogLineError,
  WorkspaceStoreError,
} from "@pokedojo/logic";
import type { Deck, DeckVersion, FormatWindowDoc, Game } from "@pokedojo/types";

import { battleLogKey } from "@pokedojo/db";
import {
  collectOpponentCardNames,
  collectPlayerNames,
  decklistsEqual,
  deriveGameSummary,
  detectOpponentArchetype,
  detectPlayers,
  InvalidDecklistError,
  parseBattleLog,
  parseDecklist,
  resolveCreateDeckMetadata,
  resolveEditDeckMetadata,
  resolveLineage,
  serializeDecklist,
  SyncedLogStore,
  SyncedLogStoreError,
  toDecklist,
  WorkspaceStore,
} from "@pokedojo/logic";
import { KNOWN_RULESET_LABELS } from "@pokedojo/types";
import { Data, Effect, Either, Option } from "effect";

/**
 * Workshop write programs. Written against the `WorkspaceStore` service so
 * server actions provide the uid-scoped Firestore layer and tests provide the
 * in-memory one. Ids and timestamps are minted here, never accepted from the
 * client.
 */

export type AddGameOutcome =
  | { readonly _tag: "ambiguous"; readonly names: readonly string[] }
  /** The log is already a Game in this workspace; nothing was written. */
  | { readonly _tag: "duplicate"; readonly deckId: string; readonly gameId: string }
  | { readonly _tag: "saved"; readonly game: Game }
  | { readonly _tag: "unparseable" };

export interface ExportBundleData {
  readonly decks: readonly Deck[];
  readonly exportedAt: number;
  readonly games: readonly Game[];
  readonly version: 3;
  readonly versions: readonly DeckVersion[];
}

export interface SaveDeckInput {
  readonly archetype: string;
  readonly decklistText: string;
  readonly metadata?: SaveDeckMetadataInput;
  readonly name: string;
  readonly notes: string;
}

export interface SaveDeckMetadataInput {
  readonly currentWindow: FormatWindowDoc | null;
  readonly format: string;
  readonly ruleset: RulesetWriteInput;
}

/** The target deck or game is not in this workspace. */
export class WorkshopNotFoundError extends Data.TaggedError("WorkshopNotFoundError")<{
  readonly id: string;
  readonly kind: "deck" | "game";
}> {}

const mintId = (prefix: string): Effect.Effect<string> =>
  Effect.sync(() => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`);

const now = Effect.sync(() => Date.now());

const deckName = (raw: string): string => {
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : "Untitled deck";
};

export interface CreateDeckInput {
  readonly currentWindow: FormatWindowDoc | null;
  readonly format: null | string | undefined;
  readonly name: string;
  readonly ruleset: RulesetWriteInput;
}

const createDeckFromMetadata = (
  name: string,
  metadata: DeckMetadata,
): Effect.Effect<Deck, WorkspaceStoreError, WorkspaceStore> =>
  Effect.gen(function* () {
    const store = yield* WorkspaceStore;
    const createdAt = yield* now;
    const id = yield* mintId("deck");
    const versionId = yield* mintId("version");
    const deck: Deck = {
      ...metadata,
      archetype: null,
      createdAt,
      currentVersionId: versionId,
      id,
      name: deckName(name),
      notes: "",
      parentDeckId: null,
      updatedAt: createdAt,
    };
    yield* store.saveDeck(deck);
    yield* store.saveDeckVersion({
      changeNote: "initial empty deck",
      createdAt,
      deckId: id,
      decklist: { sections: [] },
      id: versionId,
    });
    return deck;
  });

/** Standard create for callers with no metadata form (Inbox quick-create). */
export const createStandardDeck = (
  name: string,
  currentWindow: FormatWindowDoc | null,
): Effect.Effect<Deck, WorkspaceStoreError, WorkspaceStore> =>
  createDeckFromMetadata(name, {
    format: currentWindow?.label ?? null,
    ruleset: { id: "standard", label: KNOWN_RULESET_LABELS.standard },
  });

/** Default create for tests and callers with no current-window read. */
export const createDeck = (name: string): Effect.Effect<Deck, WorkspaceStoreError, WorkspaceStore> =>
  createStandardDeck(name, null);

export const createDeckWithMetadata = (
  input: CreateDeckInput,
): Effect.Effect<
  Deck,
  FormatNotAllowedError | InvalidFormatWindowError | InvalidRulesetError | WorkspaceStoreError,
  WorkspaceStore
> =>
  Effect.gen(function* () {
    const metadata = yield* resolveCreateDeckMetadata({
      currentWindow: input.currentWindow,
      format: input.format,
      ruleset: input.ruleset,
    });
    return yield* createDeckFromMetadata(input.name, metadata);
  });

// After the Game delete, so a failed delete never leaves a live Game with a dismissed record.
const dismissRecordOf = (gameId: string): Effect.Effect<void, SyncedLogStoreError, SyncedLogStore> =>
  Effect.gen(function* () {
    const logs = yield* SyncedLogStore;
    const record = yield* logs.findByGameId(gameId);
    if (Option.isSome(record)) yield* logs.dismissAssigned(record.value.id, gameId);
  });

/**
 * Deletes a Game, then dismisses its Synced log record so a tracker re-post stays a no-op.
 * Dismissal is best-effort: a record left pointing at a missing Game is healed by the next paste or import.
 */
const deleteGameAndRecord = (gameId: string): Effect.Effect<void, WorkspaceStoreError, SyncedLogStore | WorkspaceStore> =>
  Effect.gen(function* () {
    const store = yield* WorkspaceStore;
    yield* store.deleteGame(gameId);
    yield* dismissRecordOf(gameId).pipe(
      Effect.catchTag("SyncedLogStoreError", (error) =>
        Effect.logWarning("workshop: could not dismiss a deleted game's synced log record", { error, gameId }),
      ),
    );
  });

/** Deletes the deck together with every version and game recorded against it. */
export const deleteDeck = (
  id: string,
): Effect.Effect<void, WorkspaceStoreError, SyncedLogStore | WorkspaceStore> =>
  Effect.gen(function* () {
    const store = yield* WorkspaceStore;
    // Deck first: a racing Inbox assign then sees it gone, or its Game is committed before the listing.
    yield* store.deleteDeck(id);
    const [games, versions] = yield* Effect.all([store.listGamesForDeck(id), store.listVersionsForDeck(id)], {
      concurrency: "unbounded",
    });
    // Every delete runs even when one fails; the first failure is reported after.
    const results = yield* Effect.all(
      [
        ...games.map((game) => deleteGameAndRecord(game.id)),
        ...versions.map((version) => store.deleteDeckVersion(version.id)),
      ],
      { concurrency: 4, mode: "either" },
    );
    const failed = results.find(Either.isLeft);
    if (failed !== undefined) return yield* Effect.fail(failed.left);
  });

/** Deletes a game shown on `deckId`'s page: its own or one from a deck in its lineage. */
export const deleteGame = (
  deckId: string,
  gameId: string,
): Effect.Effect<void, WorkshopNotFoundError | WorkspaceStoreError, SyncedLogStore | WorkspaceStore> =>
  Effect.gen(function* () {
    const game = yield* requireLineageGame(deckId, gameId);
    yield* deleteGameAndRecord(game.id);
  });

/**
 * Updates a deck from the pasted decklist. A decklist change records exactly
 * one new version; an unchanged decklist updates metadata only.
 */
export const saveDeck = (
  deckId: string,
  input: SaveDeckInput,
): Effect.Effect<
  Deck,
  FormatNotAllowedError | InvalidDecklistError | InvalidFormatWindowError | InvalidRulesetError | WorkshopNotFoundError | WorkspaceStoreError,
  WorkspaceStore
> =>
  Effect.gen(function* () {
    const store = yield* WorkspaceStore;
    const deckOpt = yield* store.getDeck(deckId);
    if (Option.isNone(deckOpt)) return yield* new WorkshopNotFoundError({ id: deckId, kind: "deck" });
    const previous = deckOpt.value;

    const parsedInput = parseDecklist(input.decklistText);
    const firstError = parsedInput.errors[0];
    if (firstError !== undefined) {
      return yield* new InvalidDecklistError({
        errors: parsedInput.errors,
        message: `Line ${firstError.line}: ${firstError.message} (${firstError.rawLine})`,
      });
    }

    const metadata =
      input.metadata === undefined
        ? { format: previous.format, ruleset: previous.ruleset }
        : yield* resolveEditDeckMetadata({
            currentWindow: input.metadata.currentWindow,
            deck: previous,
            format: input.metadata.format,
            ruleset: input.metadata.ruleset,
          });

    const incomingDecklist = toDecklist(parsedInput);
    const currentVersion = Option.getOrNull(yield* store.getDeckVersion(previous.currentVersionId));
    const currentDecklist = currentVersion?.decklist ?? { sections: [] };
    // Compare against the same parser round trip the textarea uses, so stored
    // lines the parser cannot represent do not masquerade as a decklist edit.
    const roundTripped = toDecklist(parseDecklist(serializeDecklist(currentDecklist)));
    const decklistChanged = !decklistsEqual(roundTripped, incomingDecklist);
    const savedAt = yield* now;
    const versionId = decklistChanged ? yield* mintId("version") : previous.currentVersionId;
    const archetype = input.archetype.trim();
    const deck: Deck = {
      ...previous,
      ...metadata,
      archetype: archetype.length > 0 ? archetype : null,
      currentVersionId: versionId,
      name: deckName(input.name),
      notes: input.notes,
      updatedAt: savedAt,
    };

    if (decklistChanged) {
      yield* store.saveDeckVersion({
        changeNote: "browser workshop save",
        createdAt: savedAt,
        deckId,
        decklist: incomingDecklist,
        id: versionId,
      });
    }
    yield* store.saveDeck(deck);
    return deck;
  });

export interface BuildGameFromLogArgs {
  readonly createdAt: number;
  readonly deck: Deck;
  readonly deckVersionId: string;
  readonly localPlayerName: string;
  readonly opponentName: string;
  readonly profiles: readonly ArchetypeDetectionProfile[];
  readonly rawLog: string;
}

/** Parses a log with its side already resolved into a new, unsaved Game. */
export const buildGameFromLog = (args: BuildGameFromLogArgs): Effect.Effect<Game, UnmatchedBattleLogLineError> =>
  Effect.gen(function* () {
    const parsed = yield* parseBattleLog(args.rawLog, { localPlayerName: args.localPlayerName });
    const summary = deriveGameSummary(parsed, { localPlayerName: args.localPlayerName });
    const opponentCardNames = collectOpponentCardNames(parsed, args.opponentName);
    const detected = detectOpponentArchetype({ opponentCardNames, profiles: args.profiles })[0]?.archetype ?? null;
    const id = yield* mintId("game");
    return {
      createdAt: args.createdAt,
      deckId: args.deck.id,
      deckVersionId: args.deckVersionId,
      id,
      localPlayerName: args.localPlayerName,
      opponentArchetype: null,
      opponentArchetypeDetected: detected,
      opponentName: args.opponentName,
      rawLog: args.rawLog,
      summary,
    };
  });

// A Game whose deck is gone is unreachable, so it is not a duplicate.
const liveGame = (gameId: string): Effect.Effect<Option.Option<Game>, WorkspaceStoreError, WorkspaceStore> =>
  Effect.gen(function* () {
    const store = yield* WorkspaceStore;
    const game = yield* store.getGame(gameId);
    if (Option.isNone(game)) return game;
    const deck = yield* store.getDeck(game.value.deckId);
    return Option.isSome(deck) ? game : Option.none();
  });

// One retry covers a duplicate whose Game was deleted between the paste transaction and the read.
const PASTE_ATTEMPTS = 2;

/** Writes `game` through its Synced log record, so a log already in the workspace is reported, not re-added. */
const pasteGame = (
  logKey: string,
  game: Game,
): Effect.Effect<AddGameOutcome, SyncedLogStoreError | WorkshopNotFoundError | WorkspaceStoreError, SyncedLogStore | WorkspaceStore> =>
  Effect.gen(function* () {
    const logs = yield* SyncedLogStore;
    for (let attempt = 1; ; attempt += 1) {
      const result = yield* logs.pasteAssign(logKey, game, { receivedAt: game.createdAt });
      if (result._tag === "assigned") return { _tag: "saved", game };
      if (result._tag === "deck-missing") return yield* new WorkshopNotFoundError({ id: game.deckId, kind: "deck" });
      const existing = yield* liveGame(result.gameId);
      if (Option.isSome(existing)) return { _tag: "duplicate", deckId: existing.value.deckId, gameId: result.gameId };
      if (attempt >= PASTE_ATTEMPTS) {
        return yield* new SyncedLogStoreError({ message: `addGame: duplicate game ${result.gameId} keeps vanishing` });
      }
    }
  });

// Preflight only: `pasteAssign` stays the authority, this just skips parsing a log already filed.
const filedDuplicate = (
  logKey: string,
): Effect.Effect<Option.Option<AddGameOutcome>, SyncedLogStoreError | WorkspaceStoreError, SyncedLogStore | WorkspaceStore> =>
  Effect.gen(function* () {
    const logs = yield* SyncedLogStore;
    const record = yield* logs.get(logKey);
    const gameId = Option.isSome(record) && record.value.status === "assigned" ? record.value.gameId : null;
    if (gameId === null) return Option.none();
    const game = yield* liveGame(gameId);
    return Option.map(game, (existing): AddGameOutcome => ({ _tag: "duplicate", deckId: existing.deckId, gameId }));
  });

/**
 * Parse a pasted battle log and save it as a game of `deckId`. Player
 * detection runs from the log unless the client already resolved an
 * ambiguous log by naming the local player. A log already filed as a Game
 * is reported as a `duplicate` before any parsing.
 */
export const addGame = (args: {
  readonly deckId: string;
  readonly localPlayerName: string | undefined;
  readonly profiles: readonly ArchetypeDetectionProfile[];
  readonly rawLog: string;
}): Effect.Effect<
  AddGameOutcome,
  SyncedLogStoreError | UnmatchedBattleLogLineError | WorkshopNotFoundError | WorkspaceStoreError,
  SyncedLogStore | WorkspaceStore
> =>
  Effect.gen(function* () {
    const logKey = battleLogKey(args.rawLog);
    const filed = yield* filedDuplicate(logKey);
    if (Option.isSome(filed)) return filed.value;

    const store = yield* WorkspaceStore;
    const deckOpt = yield* store.getDeck(args.deckId);
    if (Option.isNone(deckOpt)) return yield* new WorkshopNotFoundError({ id: args.deckId, kind: "deck" });
    const deck = deckOpt.value;

    const players = yield* resolvePlayers(args.rawLog, args.localPlayerName);
    if (players._tag !== "resolved") return players;

    const game = yield* buildGameFromLog({
      createdAt: yield* now,
      deck,
      deckVersionId: deck.currentVersionId,
      localPlayerName: players.localPlayerName,
      opponentName: players.opponentName,
      profiles: args.profiles,
      rawLog: args.rawLog,
    });
    return yield* pasteGame(logKey, game);
  });

/** Pins the opponent archetype the user confirmed; `"unknown"` clears it. */
export const confirmOpponentArchetype = (
  deckId: string,
  gameId: string,
  value: string,
): Effect.Effect<Game, WorkshopNotFoundError | WorkspaceStoreError, WorkspaceStore> =>
  Effect.gen(function* () {
    const store = yield* WorkspaceStore;
    const stored = yield* requireLineageGame(deckId, gameId);
    const game: Game = { ...stored, opponentArchetype: value === "unknown" ? null : value };
    yield* store.saveGame(game);
    return game;
  });

export const exportBundle: Effect.Effect<ExportBundleData, WorkspaceStoreError, WorkspaceStore> = Effect.gen(
  function* () {
    const store = yield* WorkspaceStore;
    const decks = yield* store.listDecks;
    const perDeck = yield* Effect.all(
      decks.map((deck) =>
        Effect.all([store.listVersionsForDeck(deck.id), store.listGamesForDeck(deck.id)], {
          concurrency: "unbounded",
        }),
      ),
      { concurrency: 4 },
    );
    const exportedAt = yield* now;
    return {
      decks,
      exportedAt,
      games: perDeck.flatMap(([, games]) => games),
      version: 3,
      versions: perDeck.flatMap(([versions]) => versions),
    };
  },
);

// The deck page lists games across the deck's lineage, so a game is in scope
// when it belongs to any deck of that lineage — not only `deckId` itself.
const requireLineageGame = (
  deckId: string,
  gameId: string,
): Effect.Effect<Game, WorkshopNotFoundError | WorkspaceStoreError, WorkspaceStore> =>
  Effect.gen(function* () {
    const store = yield* WorkspaceStore;
    const [gameOpt, allDecks] = yield* Effect.all([store.getGame(gameId), store.listDecks], {
      concurrency: "unbounded",
    });
    if (Option.isNone(gameOpt)) return yield* new WorkshopNotFoundError({ id: gameId, kind: "game" });
    const lineageIds = new Set(resolveLineage(deckId, allDecks).decks.map((deck) => deck.id));
    lineageIds.add(deckId);
    if (!lineageIds.has(gameOpt.value.deckId)) return yield* new WorkshopNotFoundError({ id: gameId, kind: "game" });
    return gameOpt.value;
  });

export type PlayerResolution =
  | { readonly _tag: "ambiguous"; readonly names: readonly string[] }
  | { readonly _tag: "resolved"; readonly localPlayerName: string; readonly opponentName: string }
  | { readonly _tag: "unparseable" };

export const resolvePlayers = (
  rawLog: string,
  localPlayerName: string | undefined,
): Effect.Effect<PlayerResolution, UnmatchedBattleLogLineError> =>
  Effect.gen(function* () {
    const parsed = yield* parseBattleLog(rawLog);
    const names = collectPlayerNames(parsed);
    if (localPlayerName !== undefined) {
      if (!names.includes(localPlayerName)) return { _tag: "ambiguous", names };
      const opponentName = names.find((name) => name !== localPlayerName) ?? "Unknown opponent";
      return { _tag: "resolved", localPlayerName, opponentName };
    }
    const detected = detectPlayers(parsed);
    if (Either.isRight(detected)) return { _tag: "resolved", ...detected.right };
    return detected.left.reason === "ambiguous" ? { _tag: "ambiguous", names } : { _tag: "unparseable" };
  });
