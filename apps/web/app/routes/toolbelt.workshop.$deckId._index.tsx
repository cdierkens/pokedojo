import type { ArchetypeProfileDoc } from "@pokedojo/db";
import type { BattleLog, Deck, DeckVersion, Game } from "@pokedojo/types";

import { ArchetypeProfileQueries, ArchetypeProfileQueriesLayer, MatchupBaselineQueries, MatchupBaselineQueriesLayer } from "@pokedojo/db";
import { WorkspaceStore } from "@pokedojo/logic";
import { PageSpinner } from "@pokedojo/ui";
import { collectOpponentCardNames, detectOpponentArchetype } from "@pokedojo/logic/src/game-log/detect-archetype";
import { detectPlayers } from "@pokedojo/logic/src/game-log/detect-players";
import { parseBattleLog } from "@pokedojo/logic/src/game-log/parse-battle-log";
import { deriveGameSummary } from "@pokedojo/logic/src/game-log/summary";
import { resolveLineage } from "@pokedojo/logic/src/workshop/lineage";
import { buildMatchupDossier } from "@pokedojo/logic/src/workshop/matchup-dossier";
import { Effect, Either, Option } from "effect";
import { ArrowLeft, Loader2, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link, useLoaderData, useNavigate, useParams } from "react-router";

import { MatchupTable } from "~/features/workshop/MatchupTable";
import { buildMeta, SITE_URL } from "~/lib/meta";
import { runWorkshop } from "~/lib/run-workshop";

interface LoadResult {
  readonly allDecks: readonly Deck[];
  readonly currentVersion: DeckVersion | null;
  readonly deck: Deck;
  readonly games: readonly Game[];
}

export default function DeckDetail() {
  const { baselines, profiles } = useLoaderData<typeof loader>();
  const params = useParams();
  const deckId = params.deckId ?? "";
  const navigate = useNavigate();
  const [data, setData] = useState<"loading" | "not-found" | LoadResult>("loading");
  const [showAddGame, setShowAddGame] = useState(false);
  const [formName, setFormName] = useState("");
  const [formDecklist, setFormDecklist] = useState("");
  const [formNotes, setFormNotes] = useState("");
  const [formArchetype, setFormArchetype] = useState("");
  const [ambiguousPlayers, setAmbiguousPlayers] = useState<null | {
    readonly names: readonly string[];
    readonly rawLog: string;
  }>(null);
  const [addGameError, setAddGameError] = useState<null | string>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState<string | null>(null);
  const [isAddingGame, setIsAddingGame] = useState(false);

  const refresh = useCallback(async () => {
    const next = await load(deckId, profiles);
    if (next === null) {
      setData("not-found");
      return;
    }
    setData(next);
    setFormName(next.deck.name);
    setFormDecklist(next.currentVersion?.decklistText ?? "");
    setFormNotes(next.deck.notes);
    setFormArchetype(next.deck.archetype ?? "");
  }, [deckId, profiles]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (data === "loading") {
    return <PageSpinner />;
  }
  if (data === "not-found") {
    return (
      <div className="container mx-auto px-6 py-12">
        <p>Deck not found.</p>
        <Link className="text-brand" to="/toolbelt/workshop">← Back to workshop</Link>
      </div>
    );
  }

  const { allDecks, deck, games } = data;
  const lineage = resolveLineage(deck.id, allDecks);
  const lineageDeckIds = new Set(lineage.decks.map((lineageDeck) => lineageDeck.id));
  const matchupRows = buildMatchupDossier({
    baselines,
    deckArchetype: deck.archetype,
    games: games.filter((game) => lineageDeckIds.has(game.deckId)),
  });

  const handleSaveDeck = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    await saveDeck(deck, formName, formNotes, formDecklist, formArchetype);
    await refresh();
    setIsSaving(false);
  };

  const handleAddGame = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setIsAddingGame(true);
    setAddGameError(null);
    const form = new FormData(e.currentTarget);
    const rawLog = String(form.get("rawLog") ?? "");
    if (rawLog.trim().length === 0) { setIsAddingGame(false); return; }

    const parsed = await Effect.runPromise(parseBattleLog(rawLog));
    const detected = detectPlayers(parsed);
    if (Either.isLeft(detected)) {
      if (detected.left.reason === "ambiguous") {
        setAmbiguousPlayers({ names: collectPlayerNamesForPicker(parsed), rawLog });
      } else {
        setAmbiguousPlayers(null);
        setAddGameError("That game log couldn't be parsed for player names. Check that it includes both player names, then try again.");
      }
      setIsAddingGame(false);
      return;
    }

    const game = await addGame({
      deckId: deck.id,
      deckVersionId: deck.currentVersionId,
      localPlayerName: detected.right.localPlayerName,
      opponentName: detected.right.opponentName,
      profiles,
      rawLog,
    });
    setAddGameError(null);
    setAmbiguousPlayers(null);
    void navigate(`/toolbelt/workshop/${deckId}/${game.id}`);
  };

  const handleResolveAmbiguous = async (localPlayerName: string) => {
    if (ambiguousPlayers === null) return;
    const opponentName = ambiguousPlayers.names.find((name) => name !== localPlayerName) ?? "Unknown opponent";
    const game = await addGame({
      deckId: deck.id,
      deckVersionId: deck.currentVersionId,
      localPlayerName,
      opponentName,
      profiles,
      rawLog: ambiguousPlayers.rawLog,
    });
    setAddGameError(null);
    setAmbiguousPlayers(null);
    void navigate(`/toolbelt/workshop/${deckId}/${game.id}`);
  };

  const handleDeleteGame = async (id: string) => {
    if (!confirm("Delete this game?")) return;
    setIsDeleting(id);
    await deleteGame(id);
    setIsDeleting(null);
    await refresh();
  };

  return (
    <div className="container mx-auto px-6 py-12 max-w-4xl">
      <Link
        className="inline-flex items-center gap-1 text-sm text-content-subtle hover:text-brand mb-4"
        to="/toolbelt/workshop"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to workshop
      </Link>

      <form className="space-y-4 mb-10" onSubmit={handleSaveDeck}>
        <div>
          <label className="block text-sm font-medium mb-1" htmlFor="deck-name">Deck name</label>
          <input
            className="w-full rounded-lg border border-border/50 bg-surface-raised px-4 py-2 focus:border-brand focus:outline-none"
            id="deck-name"
            onChange={(e) => setFormName(e.target.value)}
            value={formName}
          />
        </div>
        <div>
          <label className="block text-sm font-medium mb-1" htmlFor="deck-list">Decklist (paste TCG Live export)</label>
          <textarea
            className="w-full rounded-lg border border-border/50 bg-surface-raised px-4 py-2 font-mono text-sm focus:border-brand focus:outline-none"
            id="deck-list"
            onChange={(e) => setFormDecklist(e.target.value)}
            rows={12}
            value={formDecklist}
          />
        </div>
        <div>
          <label className="block text-sm font-medium mb-1" htmlFor="deck-notes">Notes</label>
          <textarea
            className="w-full rounded-lg border border-border/50 bg-surface-raised px-4 py-2 focus:border-brand focus:outline-none"
            id="deck-notes"
            onChange={(e) => setFormNotes(e.target.value)}
            rows={4}
            value={formNotes}
          />
        </div>
        <div>
          <label className="block text-sm font-medium mb-1" htmlFor="deck-archetype">Archetype</label>
          <select
            className="w-full rounded-lg border border-border/50 bg-surface-raised px-4 py-2 focus:border-brand focus:outline-none"
            id="deck-archetype"
            onChange={(e) => setFormArchetype(e.target.value)}
            value={formArchetype}
          >
            <option value="">Unknown</option>
            {profiles.map((profile) => (
              <option key={profile.archetype} value={profile.archetype}>{profile.archetype}</option>
            ))}
          </select>
        </div>
        <button
          className="rounded-lg bg-brand px-4 py-2 text-white font-medium hover:bg-brand/90 disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-2"
          disabled={isSaving}
          type="submit"
        >
          {isSaving && <Loader2 className="h-4 w-4 animate-spin" />}
          {isSaving ? "Saving…" : "Save deck"}
        </button>
      </form>

      <section className="border-t border-border/30 pt-8 mb-8">
        <div className="mb-4">
          <h2 className="text-2xl font-bold">Matchups</h2>
          <p className="text-sm text-content-subtle mt-1">Aggregated across this deck lineage.</p>
        </div>
        <MatchupTable deckId={deck.id} games={games} rows={matchupRows} />
      </section>

      <div className="border-t border-border/30 pt-8">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-2xl font-bold">Games ({games.length})</h2>
          <button
            className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-white font-medium hover:bg-brand/90"
            onClick={() => setShowAddGame((v) => !v)}
            type="button"
          >
            <Plus className="h-4 w-4" />
            Add game
          </button>
        </div>

        {showAddGame && (
          <form className="space-y-4 mb-6 rounded-xl border border-border/50 bg-surface-raised p-6" onSubmit={handleAddGame}>
            <div>
              <label className="block text-sm font-medium mb-1" htmlFor="raw-log">Paste game log</label>
              <textarea
                className="w-full rounded-lg border border-border/50 bg-surface-sunken px-3 py-2 font-mono text-xs"
                id="raw-log"
                name="rawLog"
                placeholder="Setup&#10;X chose tails for the opening coin flip."
                required
                rows={10}
              />
            </div>
            {ambiguousPlayers !== null && (
              <div className="rounded-lg border border-yellow-500/30 bg-yellow-500/10 p-4 text-sm">
                <p className="font-medium text-yellow-700 dark:text-yellow-300">Which player are you?</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {ambiguousPlayers.names.map((name) => (
                    <button
                      className="rounded-lg border border-border/50 bg-surface-raised px-3 py-1.5 hover:border-brand/50"
                      key={name}
                      onClick={() => void handleResolveAmbiguous(name)}
                      type="button"
                    >
                      {name}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {addGameError !== null && (
              <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">
                {addGameError}
              </div>
            )}
            <button
              className="rounded-lg bg-brand px-4 py-2 text-white font-medium hover:bg-brand/90 disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-2"
              disabled={isAddingGame}
              type="submit"
            >
              {isAddingGame && <Loader2 className="h-4 w-4 animate-spin" />}
              {isAddingGame ? "Parsing…" : "Parse & save"}
            </button>
          </form>
        )}

        {games.length === 0 ? (
          <div className="rounded-xl border border-border/30 bg-surface-raised/50 p-8 text-center text-content-subtle">
            No games saved yet.
          </div>
        ) : (
          <ul className="space-y-3">
            {games.map((game) => (
              <li
                className="group flex items-center justify-between rounded-xl border border-border/50 bg-surface-raised p-4 hover:border-brand/50 transition-colors"
                key={game.id}
              >
                <Link className="flex-1 min-w-0" to={`/toolbelt/workshop/${deck.id}/${game.id}`}>
                  <div className="flex items-center gap-2">
                    <ResultBadge winner={game.summary.winner} />
                    <h3 className="font-semibold group-hover:text-brand transition-colors truncate">
                      vs {game.opponentName}
                    </h3>
                  </div>
                  <p className="text-sm text-content-subtle mt-1">
                    {game.summary.turnCount} turns · {game.summary.totalEntries} events ·{" "}
                    {new Date(game.createdAt).toLocaleString()}
                  </p>
                </Link>
                <select
                  aria-label="Opponent archetype"
                  className="ml-4 w-56 rounded-lg border border-border/50 bg-surface-sunken px-2 py-1 text-sm"
                  onChange={(event) => void confirmOpponentArchetype(game.id, event.target.value, refresh)}
                  value={game.opponentArchetype ?? game.opponentArchetypeDetected ?? "unknown"}
                >
                  <option value="unknown">Unknown</option>
                  {profiles.map((profile) => (
                    <option key={profile.archetype} value={profile.archetype}>{profile.archetype}</option>
                  ))}
                </select>
                <button
                  aria-label="Delete game"
                  className="ml-4 rounded p-2 text-content-subtle hover:text-red-500 hover:bg-red-500/10 disabled:opacity-50 disabled:cursor-not-allowed"
                  disabled={isDeleting === game.id}
                  onClick={() => void handleDeleteGame(game.id)}
                  type="button"
                >
                  {isDeleting === game.id ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Trash2 className="h-4 w-4" />
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export async function loader() {
  const data = await Effect.runPromise(
    Effect.gen(function* () {
      const profileQueries = yield* ArchetypeProfileQueries;
      const profiles = yield* profileQueries.listAll();
      const baselineQueries = yield* MatchupBaselineQueries;
      const baselineLists = yield* Effect.all(
        profiles.map((profile) => baselineQueries.listForArchetype(profile.archetype)),
        { concurrency: 4 },
      );
      return { baselines: baselineLists.flat(), profiles };
    }).pipe(
      Effect.provide(ArchetypeProfileQueriesLayer),
      Effect.provide(MatchupBaselineQueriesLayer),
    ),
  );
  return data;
}

export function meta() {
  return buildMeta({
    description: "Deck detail — Deck Workshop",
    title: "Deck",
    url: `${SITE_URL}/toolbelt/workshop`,
  });
}

async function addGame(args: {
  readonly deckId: string;
  readonly deckVersionId: string;
  readonly localPlayerName: string;
  readonly opponentName: string;
  readonly profiles: readonly ArchetypeProfileDoc[];
  readonly rawLog: string;
}): Promise<Game> {
  const parsed = await Effect.runPromise(parseBattleLog(args.rawLog, { localPlayerName: args.localPlayerName }));
  const summary = deriveGameSummary(parsed, { localPlayerName: args.localPlayerName });
  const opponentCardNames = collectOpponentCardNames(parsed, args.opponentName);
  const detectedArchetype = detectOpponentArchetype({ opponentCardNames, profiles: args.profiles })[0]?.archetype ?? null;
  const now = Date.now();
  const gameId = `game-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const game: Game = {
    createdAt: now,
    deckId: args.deckId,
    deckVersionId: args.deckVersionId,
    id: gameId,
    localPlayerName: args.localPlayerName,
    opponentArchetype: null,
    opponentArchetypeDetected: detectedArchetype,
    opponentName: args.opponentName,
    rawLog: args.rawLog,
    summary,
  };
  await runWorkshop(
    Effect.gen(function* () {
      const store = yield* WorkspaceStore;
      yield* store.saveGame(game);
    }),
  );
  return game;
}

function collectPlayerNamesForPicker(parsed: BattleLog): readonly string[] {
  const names = new Set<string>();
  for (const phase of parsed.phases) {
    const turn = /^(.+?)['’]s Turn$/u.exec(phase.plainTextPhaseTitle);
    const turnName = turn?.[1];
    if (turnName !== undefined) names.add(turnName);
    for (const main of phase.mainEntries) {
      const playerName = main.event.groups.playerName;
      if (playerName !== undefined) names.add(playerName);
    }
  }
  return [...names].sort((a, b) => a.localeCompare(b));
}

async function confirmOpponentArchetype(
  gameId: string,
  value: string,
  refresh: () => Promise<void>,
): Promise<void> {
  await runWorkshop(
    Effect.gen(function* () {
      const store = yield* WorkspaceStore;
      const gameOpt = yield* store.getGame(gameId);
      if (Option.isNone(gameOpt)) return;
      yield* store.saveGame({
        ...gameOpt.value,
        opponentArchetype: value === "unknown" ? null : value,
      });
    }),
  );
  await refresh();
}

async function deleteGame(id: string): Promise<void> {
  await runWorkshop(
    Effect.gen(function* () {
      const store = yield* WorkspaceStore;
      yield* store.deleteGame(id);
    }),
  );
}

async function load(
  deckId: string,
  profiles: readonly ArchetypeProfileDoc[],
): Promise<LoadResult | null> {
  return runWorkshop(
    Effect.gen(function* () {
      const store = yield* WorkspaceStore;
      const deckOpt = yield* store.getDeck(deckId);
      if (Option.isNone(deckOpt)) return null;
      const currentVersionOpt = yield* store.getDeckVersion(deckOpt.value.currentVersionId);
      const currentVersion = Option.isSome(currentVersionOpt)
        ? currentVersionOpt.value
        : null;
      const allDecks = yield* store.listDecks;
      const lineage = resolveLineage(deckId, allDecks);
      const lineageDecks = lineage.decks.length === 0 ? [Option.getOrThrow(deckOpt)] : lineage.decks;
      const stored = (yield* Effect.all(lineageDecks.map((lineageDeck) => store.listGamesForDeck(lineageDeck.id)))).flat();

      // Re-derive summaries from rawLog so parser improvements (e.g. new
      // WIN/LOSE cases like concessions) apply to previously-saved games
      // without asking the user to re-import.
      const refreshed = yield* Effect.all(
        stored.map((game) =>
          Effect.gen(function* () {
            const preparseOpt = yield* Effect.option(parseBattleLog(game.rawLog));
            if (Option.isNone(preparseOpt)) return game;
            const detected = detectPlayers(preparseOpt.value);
            if (Either.isLeft(detected)) return game;
            const parseOpt = yield* Effect.option(
              parseBattleLog(game.rawLog, { localPlayerName: detected.right.localPlayerName }),
            );
            if (Option.isNone(parseOpt)) return game;
            const nextSummary = deriveGameSummary(parseOpt.value, { localPlayerName: detected.right.localPlayerName });
            const nextDetectedArchetype =
              game.opponentArchetypeDetected ??
              detectOpponentArchetype({
                opponentCardNames: collectOpponentCardNames(parseOpt.value, detected.right.opponentName),
                profiles,
              })[0]?.archetype ??
              null;
            if (
              summariesEqual(game.summary, nextSummary) &&
              game.localPlayerName === detected.right.localPlayerName &&
              game.opponentName === detected.right.opponentName &&
              game.opponentArchetypeDetected === nextDetectedArchetype
            ) return game;
            const next: Game = {
              ...game,
              localPlayerName: detected.right.localPlayerName,
              opponentArchetypeDetected: nextDetectedArchetype,
              opponentName: detected.right.opponentName,
              summary: nextSummary,
            };
            yield* store.saveGame(next).pipe(Effect.ignoreLogged);
            return next;
          }),
        ),
      );

      return {
        allDecks,
        currentVersion,
        deck: Option.getOrThrow(deckOpt),
        games: refreshed,
      };
    }),
  );
}

function ResultBadge({ winner }: { winner: "opponent" | "self" | null }) {
  if (winner === "self") {
    return <span className="inline-block px-2 py-0.5 rounded text-xs font-medium bg-green-500/10 text-green-600">WIN</span>;
  }
  if (winner === "opponent") {
    return <span className="inline-block px-2 py-0.5 rounded text-xs font-medium bg-red-500/10 text-red-600">LOSS</span>;
  }
  return <span className="inline-block px-2 py-0.5 rounded text-xs font-medium bg-surface-sunken text-content-subtle">TIE/INCOMPLETE</span>;
}

async function saveDeck(
  deck: Deck,
  name: string,
  notes: string,
  decklistText: string,
  archetype: string,
): Promise<void> {
  const now = Date.now();
  const versionId = `version-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const nextDeck: Deck = {
    ...deck,
    archetype: archetype.trim() || null,
    currentVersionId: versionId,
    name: name.trim() || "Untitled deck",
    notes,
    updatedAt: now,
  };
  return runWorkshop(
    Effect.gen(function* () {
      const store = yield* WorkspaceStore;
      yield* store.saveDeckVersion({
        changeNote: "browser workshop save",
        createdAt: now,
        deckId: deck.id,
        decklistText,
        id: versionId,
      });
      yield* store.saveDeck(nextDeck);
    }),
  );
}

function summariesEqual(
  a: Game["summary"],
  b: Game["summary"],
): boolean {
  return (
    a.winner === b.winner &&
    a.firstKnockoutBy === b.firstKnockoutBy &&
    a.turnCount === b.turnCount &&
    a.totalEntries === b.totalEntries &&
    a.prizesByPlayer.self === b.prizesByPlayer.self &&
    a.prizesByPlayer.opponent === b.prizesByPlayer.opponent &&
    a.knockoutsByPlayer.self === b.knockoutsByPlayer.self &&
    a.knockoutsByPlayer.opponent === b.knockoutsByPlayer.opponent
  );
}
