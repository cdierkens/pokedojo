import type { MatchupRow } from "@pokedojo/logic/src/workshop/matchup-dossier";

import { Link } from "react-router";

export function MatchupDossierTable({ deckId, rows }: {
  readonly deckId: string;
  readonly rows: readonly MatchupRow[];
}) {
  if (rows.length === 0) {
    return (
      <div className="rounded-xl border border-border/30 bg-surface-raised/50 p-6 text-sm text-content-subtle">
        No tagged games yet. Confirm opponent archetypes to build the matchup dossier.
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border border-border/50 bg-surface-raised">
      <table className="w-full text-sm">
        <thead className="bg-surface-sunken text-left text-xs uppercase tracking-wide text-content-subtle">
          <tr>
            <th className="px-4 py-3">Matchup</th>
            <th className="px-4 py-3">Your record</th>
            <th className="px-4 py-3">Expected</th>
            <th className="px-4 py-3">Avg turns</th>
            <th className="px-4 py-3">First KO</th>
            <th className="px-4 py-3">Games</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const total = row.wins + row.losses + row.unfinished;
            return (
              <tr className="border-t border-border/40" key={row.opponentArchetype ?? "unknown"}>
                <td className="px-4 py-3 font-medium">{row.opponentArchetype ?? "Unknown"}</td>
                <td className="px-4 py-3">{row.wins}–{row.losses}{row.unfinished > 0 ? `–${String(row.unfinished)}` : ""}</td>
                <td className="px-4 py-3">{expectedLabel(row)}</td>
                <td className="px-4 py-3">{row.avgTurnCount}</td>
                <td className="px-4 py-3">you ({row.firstKoBySelf}/{total})</td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap gap-2">
                    {row.gameIds.map((gameId) => (
                      <Link className="text-brand hover:underline" key={gameId} to={`/toolbelt/workshop/${deckId}/${gameId}`}>
                        {gameId}
                      </Link>
                    ))}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function expectedLabel(row: MatchupRow): string {
  if (row.expectedWinPct === null || row.baselineMatchCount === null) return "—";
  return `${String(row.expectedWinPct)}% (n=${String(row.baselineMatchCount)})`;
}
