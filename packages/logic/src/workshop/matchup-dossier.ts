import type { Game } from "@pokedojo/types";

export interface MatchupBaselineDoc {
  readonly archetype: string;
  readonly formatWindow: string;
  readonly lastUpdated: string;
  readonly matchCount: number;
  readonly opponentArchetype: string;
  readonly winPct: number;
}

export interface MatchupRow {
  readonly avgTurnCount: number;
  readonly baselineMatchCount: null | number;
  readonly expectedWinPct: null | number;
  readonly firstKoBySelf: number;
  readonly gameIds: readonly string[];
  readonly losses: number;
  readonly opponentArchetype: null | string;
  readonly unfinished: number;
  readonly wins: number;
}

interface MutableGroup {
  firstKoBySelf: number;
  readonly gameIds: string[];
  losses: number;
  readonly opponentArchetype: null | string;
  totalTurns: number;
  unfinished: number;
  wins: number;
}

export const buildMatchupDossier = (args: {
  readonly baselines: readonly MatchupBaselineDoc[];
  readonly deckArchetype: null | string;
  readonly games: readonly Game[];
}): readonly MatchupRow[] => {
  const groups = new Map<string, MutableGroup>();

  for (const game of args.games) {
    const effectiveArchetype = game.opponentArchetype ?? game.opponentArchetypeDetected;
    const key = groupKey(effectiveArchetype);
    const group = groups.get(key) ?? {
      firstKoBySelf: 0,
      gameIds: [],
      losses: 0,
      opponentArchetype: effectiveArchetype,
      totalTurns: 0,
      unfinished: 0,
      wins: 0,
    };

    group.gameIds.push(game.id);
    group.totalTurns += game.summary.turnCount;
    if (game.summary.winner === "self") group.wins += 1;
    else if (game.summary.winner === "opponent") group.losses += 1;
    else group.unfinished += 1;
    if (game.summary.firstKnockoutBy === "self") group.firstKoBySelf += 1;

    groups.set(key, group);
  }

  return [...groups.values()]
    .map((group) => {
      const baseline = args.deckArchetype === null || group.opponentArchetype === null
        ? null
        : findBaseline(args.baselines, args.deckArchetype, group.opponentArchetype);
      return {
        avgTurnCount: roundOne(group.totalTurns / group.gameIds.length),
        baselineMatchCount: baseline?.matchCount ?? null,
        expectedWinPct: baseline?.winPct ?? null,
        firstKoBySelf: group.firstKoBySelf,
        gameIds: group.gameIds,
        losses: group.losses,
        opponentArchetype: group.opponentArchetype,
        unfinished: group.unfinished,
        wins: group.wins,
      } satisfies MatchupRow;
    })
    .sort((a, b) => (b.wins + b.losses + b.unfinished) - (a.wins + a.losses + a.unfinished) || matchupLabel(a).localeCompare(matchupLabel(b)));
};

function findBaseline(
  baselines: readonly MatchupBaselineDoc[],
  deckArchetype: string,
  opponentArchetype: string,
): MatchupBaselineDoc | null {
  const normalizedDeck = normalizeKey(deckArchetype);
  const normalizedOpponent = normalizeKey(opponentArchetype);
  return baselines.find(
    (baseline) =>
      normalizeKey(baseline.archetype) === normalizedDeck &&
      normalizeKey(baseline.opponentArchetype) === normalizedOpponent,
  ) ?? null;
}

function groupKey(opponentArchetype: null | string): string {
  return opponentArchetype ?? "__unknown__";
}

function matchupLabel(row: MatchupRow): string {
  return row.opponentArchetype ?? "Unknown";
}

function normalizeKey(value: string): string {
  return value.toLowerCase().replace(/\s+/gu, "-");
}

function roundOne(value: number): number {
  return Math.round(value * 10) / 10;
}
