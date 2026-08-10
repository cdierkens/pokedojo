import type { BattleLog, Deck, Game, Phase } from "@pokedojo/types";

import { WorkspaceStore } from "@pokedojo/logic";
import { detectPlayers } from "@pokedojo/logic/src/game-log/detect-players";
import { parseBattleLog } from "@pokedojo/logic/src/game-log/parse-battle-log";
import { Effect, Option } from "effect";
import { ArrowLeft, Copy } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";

import { requireFlag } from "~/lib/feature-flags.server";
import { buildMeta, SITE_URL } from "~/lib/meta";
import { runWorkshop } from "~/lib/run-workshop";

interface LoadResult {
  readonly battleLog: BattleLog;
  readonly deck: Deck;
  readonly game: Game;
  readonly rawLog: string;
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

  const { battleLog, deck, game, rawLog } = data;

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
          <p className="text-sm text-content-subtle mt-1">
            Archetype: {game.opponentArchetype ?? game.opponentArchetypeDetected ?? "Unknown"}
          </p>
        </div>
        <CopyButton label="Copy raw log" text={rawLog} />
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

      <div className="space-y-4">
        {battleLog.phases.map((phase, phaseIdx) => (
          <div className="rounded-xl border border-border/50 bg-surface-raised p-4" key={phaseIdx}>
            <h2 className="text-lg font-bold mb-2">{phaseTitle(phase)}</h2>
            <ol className="space-y-1">
              {phase.mainEntries.map((main, mainIdx) => (
                <li key={`${String(phaseIdx)}-${String(mainIdx)}`}>
                  <EntryRow raw={main.event.raw} templateKey={main.event.templateKey} />
                  {main.subEntries.length > 0 && (
                    <ul className="ml-6 mt-1 space-y-0.5 border-l border-border/40 pl-3">
                      {main.subEntries.map((sub, subIdx) => (
                        <li key={subIdx}>
                          <EntryRow raw={sub.event.raw} templateKey={sub.event.templateKey} />
                          {sub.subString !== null && (
                            <div className="ml-6 text-xs text-content-subtle whitespace-pre-wrap">
                              {sub.subString}
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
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

async function detectLocalPlayerName(rawLog: string): Promise<string> {
  const parsed = await Effect.runPromise(parseBattleLog(rawLog));
  const detected = detectPlayers(parsed);
  if (detected._tag === "Right") return detected.right.localPlayerName;
  return "";
}

function EntryRow({ raw, templateKey }: { raw: string; templateKey: string }) {
  return (
    <div className="text-sm flex items-baseline gap-2">
      <span className="text-xs font-mono text-content-subtle w-56 truncate" title={templateKey}>
        {templateKey}
      </span>
      <span className="flex-1">{raw}</span>
    </div>
  );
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
  const localPlayerName = raw.game.localPlayerName ?? await detectLocalPlayerName(raw.game.rawLog);
  const battleLog = await Effect.runPromise(
    parseBattleLog(raw.game.rawLog, { localPlayerName }),
  );
  return {
    battleLog,
    deck: raw.deck,
    game: raw.game,
    rawLog: raw.game.rawLog,
  };
}

function phaseTitle(phase: Phase): string {
  if (phase.battlePhase === "Setup") return "Setup";
  if (phase.battlePhase === "Checkup") return "Pokémon Checkup";
  return `${phase.battlePhase} — Turn ${String(phase.displayTurnNumber ?? "?")}`;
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
