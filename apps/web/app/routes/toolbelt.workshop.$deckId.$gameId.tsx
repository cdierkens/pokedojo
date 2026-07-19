import type { Deck, Game, GameLogEntry } from "@pokedojo/types";

import { WorkspaceStore } from "@pokedojo/logic";
import { parseGameLog } from "@pokedojo/logic/src/game-log/parser";
import { Effect, Option } from "effect";
import { ArrowLeft, Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";

import { requireFlag } from "~/lib/feature-flags.server";
import { buildMeta, SITE_URL } from "~/lib/meta";
import { runWorkshop } from "~/lib/run-workshop";

interface LoadResult {
  readonly annotatedLog: string;
  readonly deck: Deck;
  readonly entries: readonly GameLogEntry[];
  readonly game: Game;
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
  const [data, setData] = useState<"loading" | "not-found" | LoadResult>("loading");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const next = await load(deckId, gameId);
      if (cancelled) return;
      setData(next ?? "not-found");
    })();
    return () => { cancelled = true; };
  }, [deckId, gameId]);

  if (data === "loading") {
    return <p className="container mx-auto px-6 py-12 text-content-subtle">Loading…</p>;
  }
  if (data === "not-found") {
    return (
      <div className="container mx-auto px-6 py-12">
        <p>Game not found.</p>
        <Link className="text-brand" to="/toolbelt/workshop">← Back to workshop</Link>
      </div>
    );
  }

  const { annotatedLog, deck, entries, game, unparsedLines } = data;
  const entriesByTurn = groupByTurn(entries);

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

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
        <Stat label="Result" value={resultLabel(game.summary.winner)} />
        <Stat label="Turns" value={String(game.summary.turnCount)} />
        <Stat
          label="Prizes (you / opp)"
          value={`${game.summary.prizesByPlayer.self} / ${game.summary.prizesByPlayer.opponent}`}
        />
        <Stat
          label="KOs (you / opp)"
          value={`${game.summary.knockoutsByPlayer.self} / ${game.summary.knockoutsByPlayer.opponent}`}
        />
      </div>

      {unparsedLines.length > 0 && (
        <details className="mb-6 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4">
          <summary className="cursor-pointer text-sm font-medium text-amber-600">
            {unparsedLines.length} unparsed line(s)
          </summary>
          <pre className="mt-2 text-xs font-mono whitespace-pre-wrap">
            {unparsedLines.map((u) => `${String(u.lineNumber)}: ${u.raw}`).join("\n")}
          </pre>
        </details>
      )}

      <div className="space-y-4">
        {[...entriesByTurn.entries()].map(([turn, group]) => (
          <div className="rounded-xl border border-border/50 bg-surface-raised p-4" key={turn}>
            <h2 className="text-lg font-bold mb-2">
              Turn {turn === 0 ? "0 (setup)" : turn}
            </h2>
            <ol className="space-y-1">
              {group.map((entry, i) => (
                <li
                  className={`text-sm flex items-baseline gap-2 ${
                    entry.player === "self" ? "text-blue-600 dark:text-blue-400" : "text-purple-600 dark:text-purple-400"
                  }`}
                  key={`${String(turn)}-${String(i)}`}
                >
                  <span className="text-xs font-mono text-content-subtle w-8">
                    {entry.player === "self" ? "you" : "opp"}
                  </span>
                  <span className="text-xs font-mono text-content-subtle w-32 truncate">
                    {entry.kind}
                  </span>
                  <span className="flex-1">{describeEntry(entry)}</span>
                </li>
              ))}
            </ol>
          </div>
        ))}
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
    description: "Game review — Deck Workshop",
    title: "Game review",
    url: `${SITE_URL}/toolbelt/workshop`,
  });
}

function CopyButton({ label, text }: { label: string; text: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = () => {
    // Clipboard API can reject (e.g. non-secure context). Swallow via .catch
    // — this is a UX affordance, not a data operation.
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

function describeEntry(entry: { kind: string; meta: Record<string, unknown> }): string {
  const parts = Object.entries(entry.meta)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => `${k}=${formatValue(v)}`);
  return parts.join(" · ") || "—";
}

function formatValue(v: unknown): string {
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
    return String(v);
  }
  if (Array.isArray(v)) return `[${v.map(formatValue).join(", ")}]`;
  return JSON.stringify(v);
}

function groupByTurn<T extends { turnNumber: number }>(
  entries: readonly T[],
): Map<number, T[]> {
  const map = new Map<number, T[]>();
  for (const entry of entries) {
    const bucket = map.get(entry.turnNumber);
    if (bucket) bucket.push(entry);
    else map.set(entry.turnNumber, [entry]);
  }
  return map;
}

async function load(deckId: string, gameId: string): Promise<LoadResult | null> {
  const raw = await runWorkshop(
    Effect.gen(function* () {
      const store = yield* WorkspaceStore;
      const gameOpt = yield* store.getGame(gameId);
      const deckOpt = yield* store.getDeck(deckId);
      if (Option.isNone(gameOpt) || Option.isNone(deckOpt)) return null;
      return { deck: Option.getOrThrow(deckOpt), game: Option.getOrThrow(gameOpt) };
    }),
  );
  if (raw === null) return null;
  const parsed = await Effect.runPromise(parseGameLog(raw.game.rawLog, "cdierkens"));
  return {
    annotatedLog: parsed.annotatedLog,
    deck: raw.deck,
    entries: parsed.entries,
    game: raw.game,
    unparsedLines: parsed.unparsedLines,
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
      <div className="text-xs text-content-subtle uppercase tracking-wide">{label}</div>
      <div className="text-xl font-bold mt-1">{value}</div>
    </div>
  );
}
