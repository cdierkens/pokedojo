import type { MatchupRow } from "@pokedojo/logic/src/workshop/matchup-dossier";
import type { Game } from "@pokedojo/types";

import { Link } from "react-router";

export function MatchupTable({ deckId, games, rows }: {
  readonly deckId: string;
  readonly games: readonly Game[];
  readonly rows: readonly MatchupRow[];
}) {
  if (rows.length === 0) {
    return (
      <div className="rounded-xl border border-border/30 bg-surface-raised/50 p-6 text-sm text-content-subtle">
        Tag opponent archetypes to see matchups.
      </div>
    );
  }

  const gameMap = new Map(games.map((g) => [g.id, g]));

  return (
    <div className="overflow-hidden rounded-xl border border-border/50 bg-surface-raised">
      <table className="w-full text-sm">
        <thead className="bg-surface-sunken text-left text-xs uppercase tracking-wide text-content-subtle">
          <tr>
            <th className="px-4 py-3">Matchup</th>
            <th className="px-4 py-3">Record</th>
            <th className="px-4 py-3">WR%</th>
            <th className="px-4 py-3">Expected WR%</th>
            <th className="px-4 py-3">Avg turns</th>
            <th className="px-4 py-3">First KO</th>
            <th className="px-4 py-3">Games</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const total = row.wins + row.losses + row.unfinished;
            const wr = total > 0 ? Math.round((row.wins / total) * 100) : null;
            const diff = wr !== null && row.expectedWinPct !== null
              ? wr - row.expectedWinPct
              : null;

            return (
              <tr className="border-t border-border/40" key={row.opponentArchetype ?? "unknown"}>
                <td className="px-4 py-3 font-medium">{row.opponentArchetype ?? "Unknown"}</td>
                <td className="px-4 py-3 tabular-nums">
                  {row.wins}–{row.losses}{row.unfinished > 0 ? `–${String(row.unfinished)}` : ""}
                </td>
                <td className={`px-4 py-3 tabular-nums ${diffClass(diff, row.baselineMatchCount)}`}>
                  {wr === null ? "—" : `${String(wr)}%`}
                </td>
                <td className="px-4 py-3 tabular-nums">{metaLabel(row)}</td>
                <td className="px-4 py-3 tabular-nums">{row.avgTurnCount}</td>
                <td className="px-4 py-3 tabular-nums">{row.firstKoBySelf} of {total}</td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap gap-1.5">
                    {row.gameIds.map((gameId) => {
                      const game = gameMap.get(gameId);
                      const date = game
                        ? new Date(game.createdAt).toLocaleDateString("en-US", { day: "numeric", month: "short" })
                        : gameId;
                      return (
                        <Link
                          className="text-brand hover:underline text-xs"
                          key={gameId}
                          to={`/toolbelt/workshop/${deckId}/${gameId}`}
                        >
                          {date}
                        </Link>
                      );
                    })}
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

function diffClass(diff: null | number, baselineCount: null | number): string {
  if (diff === null || baselineCount === null) return "";
  if (diff >= 5) return "text-status-positive";
  if (diff <= -5) return "text-status-critical";
  return "";
}

function metaLabel(row: MatchupRow): string {
  if (row.expectedWinPct === null) return "—";
  return `${Math.round(row.expectedWinPct * 100)}%`;
}
