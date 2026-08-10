/* eslint-disable no-console */
import { Args, Command, Options } from "@effect/cli";
import { ArchetypeProfileQueries, ArchetypeProfileQueriesLayer, MatchupBaselineQueries, MatchupBaselineQueriesLayer } from "@pokedojo/db";
import { WorkspaceStore } from "@pokedojo/logic";
import { collectOpponentCardNames, detectOpponentArchetype } from "@pokedojo/logic/src/game-log/detect-archetype";
import { detectPlayers } from "@pokedojo/logic/src/game-log/detect-players";
import { parseBattleLog } from "@pokedojo/logic/src/game-log/parse-battle-log";
import { deriveGameSummary } from "@pokedojo/logic/src/game-log/summary";
import { buildMatchupDossier } from "@pokedojo/logic/src/workshop/matchup-dossier";
import { resolveLineage } from "@pokedojo/logic/src/workshop/lineage";
import type { Deck, DeckVersion, Game } from "@pokedojo/types";
import { WorkspaceStoreFileSystemLayer } from "@pokedojo/db/workspace/filesystem";
import { Effect, Layer, Option } from "effect";

const WorkshopLayer = Layer.mergeAll(
  WorkspaceStoreFileSystemLayer,
  ArchetypeProfileQueriesLayer,
  MatchupBaselineQueriesLayer,
);

const pasteOption = Options.boolean("paste").pipe(
  Options.withDefault(false),
  Options.withDescription("Read pasted content from stdin"),
);
const yesOption = Options.boolean("yes").pipe(
  Options.withAlias("y"),
  Options.withDefault(false),
  Options.withDescription("Confirm destructive actions"),
);
const nameOption = Options.text("name").pipe(
  Options.optional,
  Options.withDescription("Deck name"),
);
const archetypeOption = Options.text("archetype").pipe(
  Options.optional,
  Options.withDescription("Freeform archetype label"),
);
const changeNoteOption = Options.text("change-note").pipe(
  Options.optional,
  Options.withDescription("Version change note"),
);
const formatOption = Options.choice("format", ["standard", "expanded", "unlimited"]).pipe(
  Options.optional,
  Options.withDescription("Deck format"),
);
const versionOption = Options.text("version").pipe(
  Options.optional,
  Options.withDescription("Filter games by deck version id"),
);
const opponentOption = Options.text("opponent").pipe(
  Options.optional,
  Options.withDescription("Opponent handle for saved game metadata"),
);
const selfHandleOption = Options.text("self-handle").pipe(
  Options.optional,
  Options.withDescription("Your TCG Live handle override for ambiguous game logs"),
);

const deckRefArg = Args.text({ name: "deck" });
const versionAArg = Args.text({ name: "version-a" });
const versionBArg = Args.text({ name: "version-b" });
const versionIdArg = Args.text({ name: "version-id" });

function nowId(prefix: string, now: number): string {
  return `${prefix}-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function optionValue<A>(option: Option.Option<A>): A | null {
  return Option.isSome(option) ? option.value : null;
}

function readStdin(): Effect.Effect<string, Error> {
  return Effect.tryPromise({
    catch: (cause) => new Error(`Failed to read stdin: ${String(cause)}`),
    try: () => new Response(process.stdin).text(),
  });
}

function requirePaste(paste: boolean): Effect.Effect<void, Error> {
  if (paste) return Effect.void;
  return Effect.fail(new Error("This command requires --paste."));
}

function deriveDeckName(decklistText: string): string {
  const lines = decklistText.split("\n");
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    if (["Pokémon:", "Trainer:", "Energy:"].some((header) => trimmed.startsWith(header))) continue;
    const match = /^\d+\s+(.+?)\s+[A-Z0-9]{2,}\s+\d+[A-Z]?$/u.exec(trimmed);
    if (match?.[1]) return match[1];
  }
  return "Untitled deck";
}

function resolveDeck(ref: string): Effect.Effect<Deck, Error, WorkspaceStore> {
  return Effect.gen(function* () {
    const store = yield* WorkspaceStore;
    const byId = yield* store.getDeck(ref);
    if (Option.isSome(byId)) return byId.value;
    const needle = ref.toLowerCase();
    const decks = yield* store.listDecks;
    const found = decks.find((deck) => deck.name.toLowerCase() === needle);
    if (found !== undefined) return found;
    return yield* Effect.fail(new Error(`Deck not found: ${ref}`));
  });
}

function currentVersion(deck: Deck): Effect.Effect<DeckVersion, Error, WorkspaceStore> {
  return Effect.gen(function* () {
    const store = yield* WorkspaceStore;
    const version = yield* store.getDeckVersion(deck.currentVersionId);
    if (Option.isSome(version)) return version.value;
    return yield* Effect.fail(new Error(`Current version not found: ${deck.currentVersionId}`));
  });
}

function printDeck(deck: Deck, version: DeckVersion): void {
  console.log(`${deck.name} (${deck.id})`);
  console.log(`format: ${deck.format}`);
  console.log(`archetype: ${deck.archetype ?? "—"}`);
  console.log(`parentDeckId: ${deck.parentDeckId ?? "—"}`);
  console.log(`currentVersionId: ${deck.currentVersionId}`);
  console.log(`updatedAt: ${new Date(deck.updatedAt).toISOString()}`);
  console.log("");
  console.log(version.decklistText);
}

function lineDiff(a: string, b: string): string {
  const left = a.split("\n");
  const right = b.split("\n");
  const max = Math.max(left.length, right.length);
  const out = ["--- version-a", "+++ version-b"];
  for (let i = 0; i < max; i += 1) {
    const l = left[i];
    const r = right[i];
    if (l === r && l !== undefined) out.push(` ${l}`);
    else {
      if (l !== undefined) out.push(`-${l}`);
      if (r !== undefined) out.push(`+${r}`);
    }
  }
  return out.join("\n");
}

function opponentNameFromOverride(
  explicitOpponent: Option.Option<string>,
  detectedOpponent: string,
): string {
  const explicit = optionValue(explicitOpponent)?.trim();
  if (explicit !== undefined && explicit.length > 0) return explicit;
  return detectedOpponent;
}

function singlePlayerNameFromLog(rawLog: string): null | string {
  const coinFlip = /^(.+?) chose (?:heads|tails) for the opening coin flip\.$/imu.exec(rawLog);
  const coinFlipName = coinFlip?.[1]?.trim();
  return coinFlipName !== undefined && coinFlipName.length > 0 ? coinFlipName : null;
}

const deckSaveCommand = Command.make(
  "save",
  {
    archetype: archetypeOption,
    changeNote: changeNoteOption,
    format: formatOption,
    name: nameOption,
    paste: pasteOption,
  },
).pipe(
  Command.withDescription("Save a pasted decklist as a new immutable version"),
  Command.withHandler(({ archetype, changeNote, format, name, paste }) =>
    Effect.gen(function* () {
      yield* requirePaste(paste);
      const decklistText = yield* readStdin();
      const deckName = optionValue(name) ?? deriveDeckName(decklistText);
      const store = yield* WorkspaceStore;
      const existing = (yield* store.listDecks).find(
        (deck) => deck.name.toLowerCase() === deckName.toLowerCase(),
      );
      const now = Date.now();
      const deckId = existing?.id ?? nowId("deck", now);
      const versionId = nowId("version", now);
      const nextDeck: Deck = {
        archetype: optionValue(archetype) ?? existing?.archetype ?? null,
        createdAt: existing?.createdAt ?? now,
        currentVersionId: versionId,
        format: optionValue(format) ?? existing?.format ?? "standard",
        id: deckId,
        name: deckName,
        notes: existing?.notes ?? "",
        parentDeckId: existing?.parentDeckId ?? null,
        updatedAt: now,
      };
      yield* store.saveDeckVersion({
        changeNote: optionValue(changeNote),
        createdAt: now,
        deckId,
        decklistText,
        id: versionId,
      });
      yield* store.saveDeck(nextDeck);
      console.log(`deckId=${deckId}`);
      console.log(`versionId=${versionId}`);
    }).pipe(Effect.provide(WorkshopLayer), Effect.catchAll((err) => Effect.sync(() => {
      console.error(err.message);
      process.exitCode = 1;
    }))),
  ),
);

const deckListCommand = Command.make("list").pipe(
  Command.withDescription("List saved decks"),
  Command.withHandler(() =>
    Effect.gen(function* () {
      const store = yield* WorkspaceStore;
      const decks = yield* store.listDecks;
      for (const deck of decks) {
        console.log([
          deck.id,
          deck.name,
          deck.archetype ?? "—",
          deck.format,
          new Date(deck.updatedAt).toISOString(),
          deck.currentVersionId,
        ].join("\t"));
      }
    }).pipe(Effect.provide(WorkshopLayer), Effect.catchAll((err) => Effect.sync(() => {
      console.error(err.message);
      process.exitCode = 1;
    }))),
  ),
);

const deckShowCommand = Command.make("show", { ref: deckRefArg }).pipe(
  Command.withDescription("Show deck metadata and current decklist"),
  Command.withHandler(({ ref }) =>
    Effect.gen(function* () {
      const deck = yield* resolveDeck(ref);
      const version = yield* currentVersion(deck);
      printDeck(deck, version);
    }).pipe(Effect.provide(WorkshopLayer), Effect.catchAll((err) => Effect.sync(() => {
      console.error(err.message);
      process.exitCode = 1;
    }))),
  ),
);

const deckDeleteCommand = Command.make("delete", { ref: deckRefArg, yes: yesOption }).pipe(
  Command.withDescription("Delete a deck and its versions/games"),
  Command.withHandler(({ ref, yes }) =>
    Effect.gen(function* () {
      if (!yes) return yield* Effect.fail(new Error("Refusing to delete without --yes."));
      const store = yield* WorkspaceStore;
      const deck = yield* resolveDeck(ref);
      const versions = yield* store.listVersionsForDeck(deck.id);
      const games = yield* store.listGamesForDeck(deck.id);
      yield* Effect.all(games.map((game) => store.deleteGame(game.id)));
      yield* Effect.all(versions.map((version) => store.deleteDeckVersion(version.id)));
      yield* store.deleteDeck(deck.id);
      console.log(`deleted ${deck.id} (${versions.length} version(s), ${games.length} game(s))`);
    }).pipe(Effect.provide(WorkshopLayer), Effect.catchAll((err) => Effect.sync(() => {
      console.error(err.message);
      process.exitCode = 1;
    }))),
  ),
);

const deckForkCommand = Command.make("fork", { name: nameOption, ref: deckRefArg }).pipe(
  Command.withDescription("Fork a deck into a new deck identity"),
  Command.withHandler(({ name, ref }) =>
    Effect.gen(function* () {
      const forkName = optionValue(name);
      if (forkName === null || forkName.trim().length === 0) {
        return yield* Effect.fail(new Error("deck fork requires --name."));
      }
      const source = yield* resolveDeck(ref);
      const sourceVersion = yield* currentVersion(source);
      const store = yield* WorkspaceStore;
      const now = Date.now();
      const deckId = nowId("deck", now);
      const versionId = nowId("version", now);
      const deck: Deck = {
        archetype: source.archetype,
        createdAt: now,
        currentVersionId: versionId,
        format: source.format,
        id: deckId,
        name: forkName.trim(),
        notes: source.notes,
        parentDeckId: source.id,
        updatedAt: now,
      };
      yield* store.saveDeck(deck);
      yield* store.saveDeckVersion({
        changeNote: `forked from ${source.id}`,
        createdAt: now,
        deckId,
        decklistText: sourceVersion.decklistText,
        id: versionId,
      });
      console.log(`deckId=${deckId}`);
      console.log(`versionId=${versionId}`);
    }).pipe(Effect.provide(WorkshopLayer), Effect.catchAll((err) => Effect.sync(() => {
      console.error(err.message);
      process.exitCode = 1;
    }))),
  ),
);

const versionListCommand = Command.make("list", { ref: deckRefArg }).pipe(
  Command.withDescription("List versions for a deck"),
  Command.withHandler(({ ref }) =>
    Effect.gen(function* () {
      const store = yield* WorkspaceStore;
      const deck = yield* resolveDeck(ref);
      const versions = yield* store.listVersionsForDeck(deck.id);
      for (const version of versions) {
        const active = version.id === deck.currentVersionId ? "*" : " ";
        console.log(`${active} ${version.id}\t${new Date(version.createdAt).toISOString()}\t${version.changeNote ?? ""}`);
      }
    }).pipe(Effect.provide(WorkshopLayer), Effect.catchAll((err) => Effect.sync(() => {
      console.error(err.message);
      process.exitCode = 1;
    }))),
  ),
);

const versionShowCommand = Command.make("show", { versionId: versionIdArg }).pipe(
  Command.withDescription("Show a deck version"),
  Command.withHandler(({ versionId }) =>
    Effect.gen(function* () {
      const store = yield* WorkspaceStore;
      const version = yield* store.getDeckVersion(versionId);
      if (Option.isNone(version)) return yield* Effect.fail(new Error(`Version not found: ${versionId}`));
      console.log(`versionId: ${version.value.id}`);
      console.log(`deckId: ${version.value.deckId}`);
      console.log(`changeNote: ${version.value.changeNote ?? "—"}`);
      console.log("");
      console.log(version.value.decklistText);
    }).pipe(Effect.provide(WorkshopLayer), Effect.catchAll((err) => Effect.sync(() => {
      console.error(err.message);
      process.exitCode = 1;
    }))),
  ),
);

const versionDiffCommand = Command.make("diff", { a: versionAArg, b: versionBArg }).pipe(
  Command.withDescription("Diff two deck versions"),
  Command.withHandler(({ a, b }) =>
    Effect.gen(function* () {
      const store = yield* WorkspaceStore;
      const left = yield* store.getDeckVersion(a);
      const right = yield* store.getDeckVersion(b);
      if (Option.isNone(left)) return yield* Effect.fail(new Error(`Version not found: ${a}`));
      if (Option.isNone(right)) return yield* Effect.fail(new Error(`Version not found: ${b}`));
      console.log(lineDiff(left.value.decklistText, right.value.decklistText));
    }).pipe(Effect.provide(WorkshopLayer), Effect.catchAll((err) => Effect.sync(() => {
      console.error(err.message);
      process.exitCode = 1;
    }))),
  ),
);

const versionActivateCommand = Command.make("activate", { versionId: versionIdArg }).pipe(
  Command.withDescription("Set a deck's current version"),
  Command.withHandler(({ versionId }) =>
    Effect.gen(function* () {
      const store = yield* WorkspaceStore;
      const version = yield* store.getDeckVersion(versionId);
      if (Option.isNone(version)) return yield* Effect.fail(new Error(`Version not found: ${versionId}`));
      const deck = yield* resolveDeck(version.value.deckId);
      const next: Deck = {
        ...deck,
        currentVersionId: version.value.id,
        updatedAt: Date.now(),
      };
      yield* store.saveDeck(next);
      console.log(`activated ${version.value.id} for ${deck.id}`);
    }).pipe(Effect.provide(WorkshopLayer), Effect.catchAll((err) => Effect.sync(() => {
      console.error(err.message);
      process.exitCode = 1;
    }))),
  ),
);

const deckVersionCommand = Command.make("version").pipe(
  Command.withDescription("Manage deck versions"),
  Command.withSubcommands([
    versionActivateCommand,
    versionDiffCommand,
    versionListCommand,
    versionShowCommand,
  ]),
);

const deckMatchupsCommand = Command.make("matchups", { ref: deckRefArg }).pipe(
  Command.withDescription("Print matchup dossier rows for a deck lineage"),
  Command.withHandler(({ ref }) =>
    Effect.gen(function* () {
      const store = yield* WorkspaceStore;
      const deck = yield* resolveDeck(ref);
      const allDecks = yield* store.listDecks;
      const lineage = resolveLineage(deck.id, allDecks);
      const lineageDecks = lineage.decks.length === 0 ? [deck] : lineage.decks;
      const games = (yield* Effect.all(lineageDecks.map((lineageDeck) => store.listGamesForDeck(lineageDeck.id)))).flat();
      const baselineQueries = yield* MatchupBaselineQueries;
      const baselines = deck.archetype === null ? [] : yield* baselineQueries.listForArchetype(deck.archetype);
      const rows = buildMatchupDossier({ baselines, deckArchetype: deck.archetype, games });
      printMatchupRows(rows);
    }).pipe(Effect.provide(WorkshopLayer), Effect.catchAll((err) => Effect.sync(() => {
      console.error(err.message);
      process.exitCode = 1;
    }))),
  ),
);

export const deckCommand = Command.make("deck").pipe(
  Command.withDescription("Manage Workshop decks"),
  Command.withSubcommands([
    deckDeleteCommand,
    deckForkCommand,
    deckListCommand,
    deckMatchupsCommand,
    deckSaveCommand,
    deckShowCommand,
    deckVersionCommand,
  ]),
);

const gameSaveCommand = Command.make(
  "save",
  { deck: Options.text("deck"), opponent: opponentOption, paste: pasteOption, selfHandle: selfHandleOption },
).pipe(
  Command.withDescription("Save a pasted TCG Live game log"),
  Command.withHandler(({ deck, opponent, paste, selfHandle }) =>
    Effect.gen(function* () {
      yield* requirePaste(paste);
      const targetDeck = yield* resolveDeck(deck);
      const rawLog = yield* readStdin();
      const preparse = yield* parseBattleLog(rawLog).pipe(
        Effect.mapError((err) => new Error(err.message)),
      );
      const detected = detectPlayers(preparse);
      const overrideSelf = optionValue(selfHandle);
      if (detected._tag === "Left" && detected.left.reason === "ambiguous" && overrideSelf === null) {
        return yield* Effect.fail(new Error(`Player detection failed: ${detected.left.reason}. Re-run with --self-handle and optional --opponent.`));
      }
      const localPlayerName = detected._tag === "Right" ? detected.right.localPlayerName : overrideSelf ?? "";
      const detectedOpponent = detected._tag === "Right"
        ? detected.right.opponentName
        : singlePlayerNameFromLog(rawLog) ?? "Unknown opponent";
      const opponentName = opponentNameFromOverride(opponent, detectedOpponent);
      const parsed = yield* parseBattleLog(rawLog, { localPlayerName }).pipe(
        Effect.mapError((err) => new Error(err.message)),
      );
      const summary = deriveGameSummary(parsed, { localPlayerName });
      const profileQueries = yield* ArchetypeProfileQueries;
      const profiles = yield* profileQueries.listAll().pipe(Effect.catchAll(() => Effect.succeed([])));
      const opponentCardNames = collectOpponentCardNames(parsed, opponentName);
      const opponentArchetypeDetected = detectOpponentArchetype({ opponentCardNames, profiles })[0]?.archetype ?? null;
      const now = Date.now();
      const gameId = nowId("game", now);
      yield* (yield* WorkspaceStore).saveGame({
        createdAt: now,
        deckId: targetDeck.id,
        deckVersionId: targetDeck.currentVersionId,
        id: gameId,
        localPlayerName,
        opponentArchetype: null,
        opponentArchetypeDetected,
        opponentName,
        rawLog,
        summary,
      });
      console.log(`gameId=${gameId}`);
    }).pipe(Effect.provide(WorkshopLayer), Effect.catchAll((err) => Effect.sync(() => {
      console.error(err.message);
      process.exitCode = 1;
    }))),
  ),
);

const gameListCommand = Command.make(
  "list",
  { deck: Options.text("deck"), version: versionOption },
).pipe(
  Command.withDescription("List saved games for a deck"),
  Command.withHandler(({ deck, version }) =>
    Effect.gen(function* () {
      const store = yield* WorkspaceStore;
      const targetDeck = yield* resolveDeck(deck);
      const versionFilter = optionValue(version);
      const games = (yield* store.listGamesForDeck(targetDeck.id)).filter(
        (game) => versionFilter === null || game.deckVersionId === versionFilter,
      );
      for (const game of games) {
        console.log([
          game.id,
          game.deckVersionId,
          game.summary.winner ?? "—",
          game.opponentName,
          game.opponentArchetype ?? game.opponentArchetypeDetected ?? "—",
          `${game.summary.prizesByPlayer.self}-${game.summary.prizesByPlayer.opponent}`,
          new Date(game.createdAt).toISOString(),
        ].join("\t"));
      }
    }).pipe(Effect.provide(WorkshopLayer), Effect.catchAll((err) => Effect.sync(() => {
      console.error(err.message);
      process.exitCode = 1;
    }))),
  ),
);

function printMatchupRows(rows: readonly ReturnType<typeof buildMatchupDossier>[number][]): void {
  console.log(["matchup", "record", "expected", "avg_turns", "first_ko_you", "games"].join("\t"));
  for (const row of rows) {
    const record = `${String(row.wins)}-${String(row.losses)}${row.unfinished > 0 ? `-${String(row.unfinished)}` : ""}`;
    const expected = row.expectedWinPct === null || row.baselineMatchCount === null
      ? "—"
      : `${String(row.expectedWinPct)}% (n=${String(row.baselineMatchCount)})`;
    console.log([
      row.opponentArchetype ?? "Unknown",
      record,
      expected,
      String(row.avgTurnCount),
      `${String(row.firstKoBySelf)}/${String(row.gameIds.length)}`,
      row.gameIds.join(","),
    ].join("\t"));
  }
}

export const gameCommand = Command.make("game").pipe(
  Command.withDescription("Manage Workshop games"),
  Command.withSubcommands([gameListCommand, gameSaveCommand]),
);
