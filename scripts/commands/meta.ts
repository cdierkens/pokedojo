/**
 * `pnpm ops meta` — Prestige-weighted meta lookups.
 *
 * Subcommands:
 *   pnpm ops meta top                    — Weighted top archetypes (worlds >> intl >> regional)
 *   pnpm ops meta top --raw              — Unweighted counts (matches raw BQ)
 *   pnpm ops meta staples                — Cards in >= threshold of tier-1 decks
 *   pnpm ops meta archetype <name>       — Deep dive: placements, tech pieces
 *
 * All subcommands accept --json for programmatic use.
 *
 * NOTE: The Limitless ingest sources already filter to official event types
 * (regional/international/worlds/special). Online tournaments are never fetched.
 */
/* eslint-disable no-console */
import { Args, Command, Options } from "@effect/cli";
import { Effect } from "effect";

import {
  computeTechPieces,
  computeUniversalStaples,
  DEFAULT_EVENT_WEIGHTS,
  rankArchetypes,
  rankArchetypesWeighted,
  type ArchetypeSummary,
  type Decklist,
  type WeightedArchetypeSummary,
} from "../../apps/ingest/src/scripts/meta-analysis.js";
import { fetchDecklists, type FetchDecklistResult } from "../lib/meta-bq.js";

// --- Shared options ---

const windowOption = Options.integer("window").pipe(
  Options.withAlias("w"),
  Options.withDefault(90),
  Options.withDescription("Lookback window in days (default: 90)"),
);

const jsonOption = Options.boolean("json").pipe(
  Options.withDefault(false),
  Options.withDescription("Emit JSON instead of a human-readable table"),
);

const limitOption = Options.integer("limit").pipe(
  Options.withAlias("l"),
  Options.withDefault(15),
  Options.withDescription("Max rows to display (default: 15)"),
);

const rawOption = Options.boolean("raw").pipe(
  Options.withDefault(false),
  Options.withDescription("Skip prestige weighting; rank by raw decklist count"),
);

// --- Formatting helpers ---

const pad = (s: string, n: number): string => s + " ".repeat(Math.max(0, n - s.length));
const rpad = (s: string, n: number): string => " ".repeat(Math.max(0, n - s.length)) + s;

function formatFooter(result: FetchDecklistResult, windowDays: number): string {
  const latest =
    result.latestIngest === null ? "never" : new Date(result.latestIngest).toISOString();
  return (
    `\n${result.decklists.length} decklists from ${result.tournamentCount} tournaments ` +
    `(window: last ${windowDays}d, latest ingest: ${latest})\n` +
    `Prestige weights: worlds=${DEFAULT_EVENT_WEIGHTS.worlds}, ` +
    `international=${DEFAULT_EVENT_WEIGHTS.international}, ` +
    `regional=${DEFAULT_EVENT_WEIGHTS.regional}, ` +
    `special=${DEFAULT_EVENT_WEIGHTS.special}`
  );
}

function renderTopTable(
  rows: (ArchetypeSummary | WeightedArchetypeSummary)[],
  limit: number,
  weighted: boolean,
): string {
  const lines: string[] = [];
  const header = weighted
    ? `${pad("#", 4)} ${pad("Archetype", 34)} ${rpad("Score", 9)} ${rpad("Decks", 6)}  Top placements`
    : `${pad("#", 4)} ${pad("Archetype", 34)} ${rpad("Decks", 6)}  Top placements`;
  lines.push(header);
  lines.push("─".repeat(header.length));
  rows.slice(0, limit).forEach((r, i) => {
    const places = r.topPlacements.length === 0 ? "—" : r.topPlacements.join(", ");
    if (weighted && "score" in r) {
      lines.push(
        `${pad(String(i + 1), 4)} ${pad(r.archetype, 34)} ${rpad(r.score.toFixed(2), 9)} ${rpad(String(r.count), 6)}  ${places}`,
      );
    } else {
      lines.push(
        `${pad(String(i + 1), 4)} ${pad(r.archetype, 34)} ${rpad(String(r.count), 6)}  ${places}`,
      );
    }
  });
  return lines.join("\n");
}

// --- Subcommand: top ---

const topCommand = Command.make(
  "top",
  { json: jsonOption, limit: limitOption, raw: rawOption, window: windowOption },
).pipe(
  Command.withDescription("Show top archetypes (prestige-weighted by default)"),
  Command.withHandler(({ json, limit, raw, window }) =>
    Effect.tryPromise({
      catch: (err) => new Error(`Failed to fetch meta: ${String(err)}`),
      try: async () => {
        const result = await fetchDecklists({ windowDays: window });
        const ranked = raw
          ? rankArchetypes(result.decklists)
          : rankArchetypesWeighted(result.decklists);
        if (json) {
          console.log(
            JSON.stringify(
              {
                latestIngest: result.latestIngest,
                mode: raw ? "raw" : "weighted",
                results: ranked.slice(0, limit),
                totalDecklists: result.decklists.length,
                tournamentCount: result.tournamentCount,
                windowDays: window,
              },
              null,
              2,
            ),
          );
        } else {
          console.log(renderTopTable(ranked, limit, !raw));
          console.log(formatFooter(result, window));
        }
      },
    }).pipe(
      Effect.catchAll((err) =>
        Effect.sync(() => {
          console.error(String(err));
          process.exitCode = 1;
        }),
      ),
    ),
  ),
);

// --- Subcommand: staples ---

const thresholdOption = Options.float("threshold").pipe(
  Options.withDefault(0.3),
  Options.withDescription("Minimum fraction of tier-1 decks (default: 0.3)"),
);

const tier1Option = Options.integer("tier1").pipe(
  Options.withDefault(15),
  Options.withDescription("Number of top archetypes to treat as tier-1 (default: 15)"),
);

const staplesCommand = Command.make(
  "staples",
  {
    json: jsonOption,
    threshold: thresholdOption,
    tier1: tier1Option,
    window: windowOption,
  },
).pipe(
  Command.withDescription("Cards appearing in >= threshold of tier-1 decks"),
  Command.withHandler(({ json, threshold, tier1, window }) =>
    Effect.tryPromise({
      catch: (err) => new Error(`Failed to fetch meta: ${String(err)}`),
      try: async () => {
        const result = await fetchDecklists({ windowDays: window });
        const staples = computeUniversalStaples(result.decklists, {
          threshold,
          tier1Size: tier1,
        });
        if (json) {
          console.log(
            JSON.stringify(
              {
                latestIngest: result.latestIngest,
                staples,
                threshold,
                tier1Size: tier1,
                totalDecklists: result.decklists.length,
                windowDays: window,
              },
              null,
              2,
            ),
          );
        } else {
          const lines: string[] = [];
          lines.push(
            `${pad("Card", 40)} ${pad("Category", 10)} ${rpad("Presence", 10)} ${rpad("Count", 6)}`,
          );
          lines.push("─".repeat(70));
          for (const s of staples) {
            lines.push(
              `${pad(s.cardName, 40)} ${pad(s.category, 10)} ${rpad(`${(s.presenceRate * 100).toFixed(1)}%`, 10)} ${rpad(String(s.tier1Count), 6)}`,
            );
          }
          console.log(lines.join("\n"));
          console.log(formatFooter(result, window));
        }
      },
    }).pipe(
      Effect.catchAll((err) =>
        Effect.sync(() => {
          console.error(String(err));
          process.exitCode = 1;
        }),
      ),
    ),
  ),
);

// --- Subcommand: archetype ---

const archetypeArg = Args.text({ name: "name" }).pipe(
  Args.withDescription("Archetype name (case-insensitive substring match)"),
);

interface PlacementEntry {
  eventType?: string;
  placement: number;
  tournamentName?: string;
}

function summarizeArchetype(decks: Decklist[]): {
  count: number;
  placementDist: Record<string, number>;
  recentPlacements: PlacementEntry[];
  score: number;
  techPieces: { cardName: string; inclusion: number }[];
} {
  const scored = rankArchetypesWeighted(decks);
  const score = scored[0]?.score ?? 0;
  const placementDist: Record<string, number> = {
    "1st": 0,
    "top-4": 0,
    "top-8": 0,
    "top-32": 0,
    other: 0,
  };
  const recentPlacements: PlacementEntry[] = [];
  for (const d of decks) {
    const p = d.placement ?? null;
    if (p === null) {
      placementDist.other += 1;
      continue;
    }
    if (p === 1) placementDist["1st"] += 1;
    else if (p <= 4) placementDist["top-4"] += 1;
    else if (p <= 8) placementDist["top-8"] += 1;
    else if (p <= 32) placementDist["top-32"] += 1;
    else placementDist.other += 1;
    recentPlacements.push({
      eventType: d.eventType,
      placement: p,
      tournamentName: d.tournamentName,
    });
  }
  recentPlacements.sort((a, b) => a.placement - b.placement);

  // Tech pieces = 1-2 copy cards appearing in >= 40% of this archetype's lists
  const cardCounts = new Map<string, number>();
  for (const d of decks) {
    const seen = new Set<string>();
    for (const c of d.cards) {
      if (c.count < 1 || c.count > 2) continue;
      if (seen.has(c.name)) continue;
      seen.add(c.name);
      cardCounts.set(c.name, (cardCounts.get(c.name) ?? 0) + 1);
    }
  }
  const techPieces: { cardName: string; inclusion: number }[] = [];
  for (const [cardName, count] of cardCounts) {
    const inclusion = count / decks.length;
    if (inclusion >= 0.4) techPieces.push({ cardName, inclusion });
  }
  techPieces.sort((a, b) => b.inclusion - a.inclusion);

  return {
    count: decks.length,
    placementDist,
    recentPlacements: recentPlacements.slice(0, 10),
    score,
    techPieces: techPieces.slice(0, 15),
  };
}

const archetypeCommand = Command.make(
  "archetype",
  { json: jsonOption, name: archetypeArg, window: windowOption },
).pipe(
  Command.withDescription("Deep-dive on a single archetype"),
  Command.withHandler(({ json, name, window }) =>
    Effect.tryPromise({
      catch: (err) => new Error(`Failed to fetch meta: ${String(err)}`),
      try: async () => {
        const result = await fetchDecklists({ windowDays: window });
        const needle = name.toLowerCase();
        const matched = result.decklists.filter((d) =>
          d.archetype.toLowerCase().includes(needle),
        );
        if (matched.length === 0) {
          console.error(`No archetype matched "${name}" in the last ${window}d.`);
          console.error(`Try: pnpm ops meta top --window ${window}`);
          process.exitCode = 1;
          return;
        }
        const distinctArchetypes = Array.from(new Set(matched.map((d) => d.archetype)));
        const summary = summarizeArchetype(matched);
        if (json) {
          console.log(
            JSON.stringify(
              {
                latestIngest: result.latestIngest,
                matchedArchetypes: distinctArchetypes,
                query: name,
                summary,
                windowDays: window,
              },
              null,
              2,
            ),
          );
        } else {
          console.log(
            `\n${distinctArchetypes.join(" / ")} — ${summary.count} decklists, weighted score ${summary.score.toFixed(2)}`,
          );
          console.log(
            `Placements: 1st=${summary.placementDist["1st"]}, top-4=${summary.placementDist["top-4"]}, ` +
              `top-8=${summary.placementDist["top-8"]}, top-32=${summary.placementDist["top-32"]}, ` +
              `other=${summary.placementDist.other}`,
          );

          if (summary.recentPlacements.length > 0) {
            console.log(`\nBest recent placements:`);
            for (const p of summary.recentPlacements) {
              const evt = p.eventType === undefined ? "?" : p.eventType;
              const t = p.tournamentName ?? "(unknown tournament)";
              console.log(`  ${rpad(String(p.placement), 4)}  [${pad(evt, 13)}] ${t}`);
            }
          }

          if (summary.techPieces.length > 0) {
            console.log(`\nCommon tech pieces (1-2 copies, ≥40% inclusion):`);
            for (const t of summary.techPieces) {
              console.log(`  ${pad(t.cardName, 40)} ${(t.inclusion * 100).toFixed(0)}%`);
            }
          }
          console.log(formatFooter(result, window));
        }
      },
    }).pipe(
      Effect.catchAll((err) =>
        Effect.sync(() => {
          console.error(String(err));
          process.exitCode = 1;
        }),
      ),
    ),
  ),
);

// --- Root ---

export const metaCommand = Command.make("meta").pipe(
  Command.withDescription("Prestige-weighted meta lookups from Limitless data"),
  Command.withSubcommands([topCommand, staplesCommand, archetypeCommand]),
);
