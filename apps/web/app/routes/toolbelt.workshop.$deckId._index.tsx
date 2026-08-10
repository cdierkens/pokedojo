import type { Deck, DeckVersion, Game } from "@pokedojo/types";

import { WorkspaceStore } from "@pokedojo/logic";
import { parseBattleLog } from "@pokedojo/logic/src/game-log/parse-battle-log";
import { deriveGameSummary } from "@pokedojo/logic/src/game-log/summary";
import { Effect, Option } from "effect";
import { ArrowLeft, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { requireFlag } from "~/lib/feature-flags.server";
import { buildMeta, SITE_URL } from "~/lib/meta";
import { runWorkshop } from "~/lib/run-workshop";

interface LoadResult {
  readonly currentVersion: DeckVersion | null;
  readonly deck: Deck;
  readonly games: readonly Game[];
}

export default function DeckDetail() {
  const params = useParams();
  const deckId = params.deckId ?? "";
  const navigate = useNavigate();
  const [data, setData] = useState<"loading" | "not-found" | LoadResult>("loading");
  const [showAddGame, setShowAddGame] = useState(false);
  const [formName, setFormName] = useState("");
  const [formDecklist, setFormDecklist] = useState("");
  const [formNotes, setFormNotes] = useState("");

  const refresh = useCallback(async () => {
    const next = await load(deckId);
    if (next === null) {
      setData("not-found");
      return;
    }
    setData(next);
    setFormName(next.deck.name);
    setFormDecklist(next.currentVersion?.decklistText ?? "");
    setFormNotes(next.deck.notes);
  }, [deckId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (data === "loading") {
    return <p className="container mx-auto px-6 py-12 text-content-subtle">Loading…</p>;
  }
  if (data === "not-found") {
    return (
      <div className="container mx-auto px-6 py-12">
        <p>Deck not found.</p>
        <Link className="text-brand" to="/toolbelt/workshop">← Back to workshop</Link>
      </div>
    );
  }

  const { deck, games } = data;

  const handleSaveDeck = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveDeck(deck, formName, formNotes, formDecklist);
    await refresh();
  };

  const handleAddGame = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const opponentName = String(form.get("opponentName") ?? "").trim() || "Unknown opponent";
    const rawLog = String(form.get("rawLog") ?? "");
    const selfHandle = String(form.get("selfHandle") ?? "").trim() || "cdierkens";
    if (rawLog.trim().length === 0) return;
    const game = await addGame(deck.id, deck.currentVersionId, opponentName, rawLog, selfHandle);
    void navigate(`/toolbelt/workshop/${deckId}/${game.id}`);
  };

  const handleDeleteGame = async (id: string) => {
    if (!confirm("Delete this game?")) return;
    await deleteGame(id);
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
        <button
          className="rounded-lg bg-brand px-4 py-2 text-white font-medium hover:bg-brand/90"
          type="submit"
        >
          Save deck
        </button>
      </form>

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
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium mb-1" htmlFor="self-handle">Your handle</label>
                <input
                  className="w-full rounded-lg border border-border/50 bg-surface-sunken px-3 py-2"
                  defaultValue="cdierkens"
                  id="self-handle"
                  name="selfHandle"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1" htmlFor="opponent-name">Opponent name</label>
                <input
                  className="w-full rounded-lg border border-border/50 bg-surface-sunken px-3 py-2"
                  id="opponent-name"
                  name="opponentName"
                  placeholder="Unknown opponent"
                />
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium mb-1" htmlFor="raw-log">Paste game log</label>
              <textarea
                className="w-full rounded-lg border border-border/50 bg-surface-sunken px-3 py-2 font-mono text-xs"
                id="raw-log"
                name="rawLog"
                placeholder="Setup&#10;X chose tails for the opening coin flip.&#10;..."
                required
                rows={10}
              />
            </div>
            <button
              className="rounded-lg bg-brand px-4 py-2 text-white font-medium hover:bg-brand/90"
              type="submit"
            >
              Parse & save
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
                <button
                  aria-label="Delete game"
                  className="ml-4 rounded p-2 text-content-subtle hover:text-red-500 hover:bg-red-500/10"
                  onClick={() => void handleDeleteGame(game.id)}
                  type="button"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export async function loader({ request }: { request: Request }) {
  await requireFlag("workshop", request);
  return null;
}

export function meta() {
  return buildMeta({
    description: "Deck detail — Deck Workshop",
    title: "Deck",
    url: `${SITE_URL}/toolbelt/workshop`,
  });
}

async function addGame(
  deckId: string,
  deckVersionId: string,
  opponentName: string,
  rawLog: string,
  selfHandle: string,
): Promise<Game> {
  const parsed = await Effect.runPromise(parseBattleLog(rawLog, { localPlayerName: selfHandle }));
  const summary = deriveGameSummary(parsed, { localPlayerName: selfHandle });
  const now = Date.now();
  const gameId = `game-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const game: Game = {
    createdAt: now,
    deckId,
    deckVersionId,
    id: gameId,
    localPlayerName: selfHandle,
    opponentArchetype: null,
    opponentArchetypeDetected: null,
    opponentName,
    rawLog,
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

async function deleteGame(id: string): Promise<void> {
  await runWorkshop(
    Effect.gen(function* () {
      const store = yield* WorkspaceStore;
      yield* store.deleteGame(id);
    }),
  );
}

async function load(deckId: string): Promise<LoadResult | null> {
  return runWorkshop(
    Effect.gen(function* () {
      const store = yield* WorkspaceStore;
      const deckOpt = yield* store.getDeck(deckId);
      if (Option.isNone(deckOpt)) return null;
      const currentVersionOpt = yield* store.getDeckVersion(deckOpt.value.currentVersionId);
      const currentVersion = Option.isSome(currentVersionOpt)
        ? currentVersionOpt.value
        : null;
      const stored = yield* store.listGamesForDeck(deckId);

      // Re-derive summaries from rawLog so parser improvements (e.g. new
      // WIN/LOSE cases like concessions) apply to previously-saved games
      // without asking the user to re-import.
      const refreshed = yield* Effect.all(
        stored.map((game) =>
          Effect.gen(function* () {
            const parseOpt = yield* Effect.option(
              parseBattleLog(game.rawLog, { localPlayerName: "cdierkens" }),
            );
            if (Option.isNone(parseOpt)) return game;
            const nextSummary = deriveGameSummary(parseOpt.value, { localPlayerName: "cdierkens" });
            if (summariesEqual(game.summary, nextSummary)) return game;
            const next: Game = { ...game, summary: nextSummary };
            yield* store.saveGame(next).pipe(Effect.ignoreLogged);
            return next;
          }),
        ),
      );

      return {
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
): Promise<void> {
  const now = Date.now();
  const versionId = `version-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const nextDeck: Deck = {
    ...deck,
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
    a.turnCount === b.turnCount &&
    a.totalEntries === b.totalEntries &&
    a.prizesByPlayer.self === b.prizesByPlayer.self &&
    a.prizesByPlayer.opponent === b.prizesByPlayer.opponent &&
    a.knockoutsByPlayer.self === b.knockoutsByPlayer.self &&
    a.knockoutsByPlayer.opponent === b.knockoutsByPlayer.opponent
  );
}
