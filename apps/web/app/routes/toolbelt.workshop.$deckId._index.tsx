import type { Deck, Game } from "@pokedojo/types";
import type { ClientActionFunctionArgs, ClientLoaderFunctionArgs } from "react-router";

import { WorkspaceStore } from "@pokedojo/logic";
import { parseGameLog } from "@pokedojo/logic/src/game-log/parser";
import { deriveGameSummary } from "@pokedojo/logic/src/game-log/summary";
import { Effect, Option } from "effect";
import { ArrowLeft, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Form, Link, redirect, useLoaderData } from "react-router";

import { buildMeta, SITE_URL } from "~/lib/meta";
import { runWorkshop } from "~/lib/run-workshop";

export async function clientAction({ params, request }: ClientActionFunctionArgs) {
  const deckId = params.deckId ?? "";
  const form = await request.formData();
  const intent = form.get("intent");

  if (intent === "save-deck") {
    const name = String(form.get("name") ?? "").trim() || "Untitled deck";
    const decklistText = String(form.get("decklistText") ?? "");
    const notes = String(form.get("notes") ?? "");
    await runWorkshop(
      Effect.gen(function* () {
        const store = yield* WorkspaceStore;
        const existing = yield* store.getDeck(deckId);
        if (Option.isNone(existing)) return;
        const current = Option.getOrThrow(existing);
        const updated: Deck = {
          ...current,
          decklistText,
          name,
          notes,
          updatedAt: Date.now(),
        };
        yield* store.saveDeck(updated);
      }),
    );
    return null;
  }

  if (intent === "add-game") {
    const opponentName = String(form.get("opponentName") ?? "").trim() || "Unknown opponent";
    const rawLog = String(form.get("rawLog") ?? "");
    const selfHandle = String(form.get("selfHandle") ?? "").trim() || "cdierkens";
    if (rawLog.trim().length === 0) return null;

    const parsed = await Effect.runPromise(parseGameLog(rawLog, selfHandle));
    const summary = deriveGameSummary(parsed);
    const now = Date.now();
    const gameId = `game-${now.toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const game: Game = {
      createdAt: now,
      deckId,
      id: gameId,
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
    return redirect(`/toolbelt/workshop/${deckId}/${gameId}`);
  }

  if (intent === "delete-game") {
    const gameId = String(form.get("gameId") ?? "");
    if (gameId.length > 0) {
      await runWorkshop(
        Effect.gen(function* () {
          const store = yield* WorkspaceStore;
          yield* store.deleteGame(gameId);
        }),
      );
    }
    return null;
  }

  return null;
}

export async function clientLoader({ params }: ClientLoaderFunctionArgs) {
  const deckId = params.deckId ?? "";
  const { deckOpt, games } = await runWorkshop(
    Effect.gen(function* () {
      const store = yield* WorkspaceStore;
      const deckOpt = yield* store.getDeck(deckId);
      const games = yield* store.listGamesForDeck(deckId);
      return { deckOpt, games };
    }),
  );
  if (Option.isNone(deckOpt)) {
    // eslint-disable-next-line no-restricted-syntax -- Intentional: React Router requires thrown Response for error boundaries
    throw new Response("Deck not found", { status: 404 });
  }
  return { deck: Option.getOrThrow(deckOpt), games };
}

export default function DeckDetail() {
  const { deck, games } = useLoaderData<typeof clientLoader>();
  const [showAddGame, setShowAddGame] = useState(false);

  return (
    <div className="container mx-auto px-6 py-12 max-w-4xl">
      <Link
        className="inline-flex items-center gap-1 text-sm text-content-subtle hover:text-brand mb-4"
        to="/toolbelt/workshop"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to workshop
      </Link>

      <Form className="space-y-4 mb-10" method="post">
        <input name="intent" type="hidden" value="save-deck" />
        <div>
          <label className="block text-sm font-medium mb-1">Deck name</label>
          <input
            className="w-full rounded-lg border border-border/50 bg-surface px-4 py-2 focus:border-brand focus:outline-none"
            defaultValue={deck.name}
            name="name"
          />
        </div>
        <div>
          <label className="block text-sm font-medium mb-1">Decklist (paste TCG Live export)</label>
          <textarea
            className="w-full rounded-lg border border-border/50 bg-surface px-4 py-2 font-mono text-sm focus:border-brand focus:outline-none"
            defaultValue={deck.decklistText}
            name="decklistText"
            rows={12}
          />
        </div>
        <div>
          <label className="block text-sm font-medium mb-1">Notes</label>
          <textarea
            className="w-full rounded-lg border border-border/50 bg-surface px-4 py-2 focus:border-brand focus:outline-none"
            defaultValue={deck.notes}
            name="notes"
            rows={4}
          />
        </div>
        <button
          className="rounded-lg bg-brand px-4 py-2 text-white font-medium hover:bg-brand/90"
          type="submit"
        >
          Save deck
        </button>
      </Form>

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
          <Form className="space-y-4 mb-6 rounded-xl border border-border/50 bg-surface p-6" method="post">
            <input name="intent" type="hidden" value="add-game" />
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium mb-1">Your handle</label>
                <input
                  className="w-full rounded-lg border border-border/50 bg-surface-sunken px-3 py-2"
                  defaultValue="cdierkens"
                  name="selfHandle"
                />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Opponent name</label>
                <input
                  className="w-full rounded-lg border border-border/50 bg-surface-sunken px-3 py-2"
                  name="opponentName"
                  placeholder="Unknown opponent"
                />
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium mb-1">Paste game log</label>
              <textarea
                className="w-full rounded-lg border border-border/50 bg-surface-sunken px-3 py-2 font-mono text-xs"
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
          </Form>
        )}

        {games.length === 0 ? (
          <div className="rounded-xl border border-border/30 bg-surface/50 p-8 text-center text-content-subtle">
            No games saved yet.
          </div>
        ) : (
          <ul className="space-y-3">
            {games.map((game) => (
              <li
                className="group flex items-center justify-between rounded-xl border border-border/50 bg-surface p-4 hover:border-brand/50 transition-colors"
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
                <Form method="post" onSubmit={(e) => { if (!confirm("Delete this game?")) e.preventDefault(); }}>
                  <input name="intent" type="hidden" value="delete-game" />
                  <input name="gameId" type="hidden" value={game.id} />
                  <button
                    aria-label="Delete game"
                    className="ml-4 rounded p-2 text-content-subtle hover:text-red-500 hover:bg-red-500/10"
                    type="submit"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </Form>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export function meta() {
  return buildMeta({
    description: "Deck detail — Deck Workshop",
    title: "Deck",
    url: `${SITE_URL}/toolbelt/workshop`,
  });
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
