import type { Deck, GameIR, SavedGame } from "@pokedojo/types";

import { WorkspaceStore } from "@pokedojo/logic";
import { annotateGame, unparsedMoves } from "@pokedojo/logic/src/game/annotate";
import { parseGame } from "@pokedojo/logic/src/game/parser";
import { Effect, Option } from "effect";
import { ArrowLeft, Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";

import { buildMeta, SITE_URL } from "~/lib/meta";
import { runWorkshop } from "~/lib/run-workshop";

interface LoadResult {
  readonly annotatedLog: string;
  readonly deck: Deck;
  readonly game: SavedGame;
  readonly parsed: GameIR.Game;
  readonly unparsedLines: readonly UnparsedLineInfo[];
}

interface UnparsedLineInfo {
  readonly lineNumber: number;
  readonly raw: string;
}

export default function GameReview() {
  const params = useParams();
  const deckId = params.deckId ?? "";
  const gameId = params.gameId ?? "";
  const [data, setData] = useState<"loading" | "not-found" | LoadResult>(
    "loading",
  );

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const next = await load(deckId, gameId);
      if (cancelled) return;
      setData(next ?? "not-found");
    })();
    return () => {
      cancelled = true;
    };
  }, [deckId, gameId]);

  if (data === "loading") {
    return (
      <p className="container mx-auto px-6 py-12 text-content-subtle">
        Loading…
      </p>
    );
  }
  if (data === "not-found") {
    return (
      <div className="container mx-auto px-6 py-12">
        <p>Game not found.</p>
        <Link className="text-brand" to="/toolbelt/workshop">
          ← Back to workshop
        </Link>
      </div>
    );
  }

  const { annotatedLog, deck, game, parsed, unparsedLines } = data;

  return (
    <div className="container mx-auto px-6 py-12 max-w-4xl">
      <Link
        className="inline-flex items-center gap-1 text-sm text-content-subtle hover:text-brand mb-4"
        to={`/toolbelt/workshop/${deck.id}`}
      >
        <ArrowLeft className="h-4 w-4" />
        Back to {deck.name}
      </Link>

      <div className="mb-6 flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Game vs {game.opponentName}</h1>
          <p className="text-sm text-content-subtle mt-1">
            {new Date(game.createdAt).toLocaleString()}
          </p>
        </div>
        <CopyButton label="Copy annotated log" text={annotatedLog} />
      </div>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-4 mb-8">
        <Stat label="Result" value={resultLabel(game.summary.winner)} />
        <Stat label="Turns" value={String(game.summary.turnCount)} />
        <Stat
          label="Prizes (you / opp)"
          value={`${String(game.summary.prizesByPlayer.self)} / ${String(game.summary.prizesByPlayer.opponent)}`}
        />
        <Stat
          label="KOs (you / opp)"
          value={`${String(game.summary.knockoutsByPlayer.self)} / ${String(game.summary.knockoutsByPlayer.opponent)}`}
        />
        <Stat
          label="Coverage"
          value={`${(parsed.coverage.ratio * 100).toFixed(0)}%`}
        />
      </div>

      {unparsedLines.length > 0 && (
        <details className="mb-6 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4">
          <summary className="cursor-pointer text-sm font-medium text-amber-600">
            {unparsedLines.length} unparsed line(s)
          </summary>
          <pre className="mt-2 text-xs font-mono whitespace-pre-wrap">
            {unparsedLines
              .map((u) => `${String(u.lineNumber)}: ${u.raw}`)
              .join("\n")}
          </pre>
        </details>
      )}

      <div className="space-y-4">
        {parsed.turns.map((turn) => (
          <div
            className="rounded-xl border border-border/50 bg-surface-raised p-4"
            key={turn.turnNumber}
          >
            <h2 className="text-lg font-bold mb-2">
              Turn {String(turn.turnNumber)} · {turn.actor}
            </h2>
            <ol className="space-y-1">
              {turn.moves.map((move, i) => (
                <li
                  className={`text-sm flex items-baseline gap-2 ${
                    move.actor === "self"
                      ? "text-blue-600 dark:text-blue-400"
                      : "text-purple-600 dark:text-purple-400"
                  }`}
                  key={`${String(turn.turnNumber)}-${String(i)}`}
                >
                  <span className="text-xs font-mono text-content-subtle w-8">
                    {move.actor === "self" ? "you" : "opp"}
                  </span>
                  <span className="text-xs font-mono text-content-subtle w-40 truncate">
                    {move.type === "action" ? "A " : "E "}
                    {move.kind}
                  </span>
                  <span className="flex-1">{describeMove(move)}</span>
                </li>
              ))}
            </ol>
          </div>
        ))}
      </div>
    </div>
  );
}

export function meta() {
  return buildMeta({
    description: "Game review — Deck Workshop",
    title: "Game review",
    url: `${SITE_URL}/toolbelt/workshop`,
  });
}

function CopyButton({ label, text }: { label: string; text: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = () => {
    navigator.clipboard
      .writeText(text)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      })
      .catch(() => {
        // no-op
      });
  };
  return (
    <button
      className="inline-flex items-center gap-2 rounded-lg border border-border/50 bg-surface-raised px-3 py-1.5 text-sm hover:border-brand/50"
      onClick={handleCopy}
      type="button"
    >
      <Copy className="h-3.5 w-3.5" />
      {copied ? "Copied!" : label}
    </button>
  );
}

function describeMove(move: GameIR.Move): string {
  const parts: string[] = [];
  if (move.card !== undefined) parts.push(move.card.name);
  if (move.type === "event" && move.amount !== undefined) {
    parts.push(`(${String(move.amount)})`);
  }
  if (move.type === "action" && move.effects.length > 0) {
    const effectSummary = move.effects
      .map((e) => e.kind.toLowerCase())
      .join(", ");
    parts.push(`→ ${effectSummary}`);
  }
  return parts.join(" ") || move.raw;
}

async function load(
  deckId: string,
  gameId: string,
): Promise<LoadResult | null> {
  const raw = await runWorkshop(
    Effect.gen(function* () {
      const store = yield* WorkspaceStore;
      const gameOpt = yield* store.getSavedGame(gameId);
      const deckOpt = yield* store.getDeck(deckId);
      if (Option.isNone(gameOpt) || Option.isNone(deckOpt)) return null;
      return {
        deck: Option.getOrThrow(deckOpt),
        game: Option.getOrThrow(gameOpt),
      };
    }),
  );
  if (raw === null) return null;
  const parsed = await Effect.runPromise(parseGame(raw.game.rawLog));
  return {
    annotatedLog: annotateGame(parsed),
    deck: raw.deck,
    game: raw.game,
    parsed,
    unparsedLines: unparsedMoves(parsed),
  };
}

function resultLabel(winner: "opponent" | "self" | null): string {
  if (winner === "self") return "WIN";
  if (winner === "opponent") return "LOSS";
  return "—";
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border/50 bg-surface-raised p-4">
      <div className="text-xs text-content-subtle uppercase tracking-wide">
        {label}
      </div>
      <div className="text-xl font-bold mt-1">{value}</div>
    </div>
  );
}
