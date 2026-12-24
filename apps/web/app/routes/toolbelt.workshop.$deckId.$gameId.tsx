import type { Phase } from "@pokedojo/types";
import type { LoaderFunctionArgs } from "react-router";

import { Button } from "@pokedojo/ui";
import { ArrowLeft, Copy } from "lucide-react";
import { useState } from "react";
import { Link, useLoaderData } from "react-router";

import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { loadGameReview } from "~/features/workshop/loaders";
import { useWorkspaceSession } from "~/features/workshop/useWorkspaceSession";
import { WorkspaceGate } from "~/features/workshop/WorkspaceGate";
import { track } from "~/lib/analytics";
import { buildMeta, SITE_URL } from "~/lib/meta";
import { loadWorkspace } from "~/lib/workshop.server";

export function ErrorBoundary() {
  return <RouteErrorBoundary backTo={{ href: "/toolbelt/workshop", label: "Back to workshop" }} />;
}

export default function GameReview() {
  const { review, sessionUid } = useLoaderData<typeof loader>();
  const sessionStatus = useWorkspaceSession(sessionUid);

  if (review === null) {
    return (
      <div className="container mx-auto px-6 py-12">
        <WorkspaceGate status={sessionStatus}>
          <p>Game not found.</p>
        </WorkspaceGate>
        <Link className="text-brand" to="/toolbelt/workshop">← Back to workshop</Link>
      </div>
    );
  }

  const { battleLog, deck, game } = review;
  const rawLog = game.rawLog;

  return (
    <div className="container mx-auto px-6 py-12 max-w-4xl">
      <Link
        className="inline-flex items-center gap-1 text-sm text-content-subtle hover:text-brand mb-4"
        to={`/toolbelt/workshop/${deck.id}?tab=track`}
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

export async function loader({ params, request }: LoaderFunctionArgs) {
  const deckId = params.deckId ?? "";
  const gameId = params.gameId ?? "";
  const { data: review, sessionUid } = await loadWorkspace(request, loadGameReview(deckId, gameId), {
    guest: null,
    spanName: "workshop.game",
  });
  return { review, sessionUid };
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
        track("share", { surface: "raw-log" });
        setTimeout(() => setCopied(false), 1500);
      })
      .catch(() => {
        // no-op
      });
  };
  return (
    <Button onClick={handleCopy} size="sm" type="button" variant="outline">
      <Copy className="h-3.5 w-3.5" />
      {copied ? "Copied!" : label}
    </Button>
  );
}

function EntryRow({ raw, templateKey }: { raw: string; templateKey: string }) {
  return (
    <div className="text-sm flex flex-col gap-0.5 md:flex-row md:items-baseline md:gap-2">
      <span
        className="text-xs font-mono text-content-subtle truncate md:w-56 md:shrink-0"
        title={templateKey}
      >
        {templateKey}
      </span>
      <span className="flex-1">{raw}</span>
    </div>
  );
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
