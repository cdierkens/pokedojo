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
import { Args, Command, Options } from "@effect/cli";
import { Effect } from "effect";

import {
  type ArchetypeSummary,
  computeCardInclusion,
  computeUniversalStaples,
  type Decklist,
  DEFAULT_EVENT_WEIGHTS,
  filterByRequiredPokemon,
  filterByVariant,
  rankArchetypes,
  rankArchetypesWeighted,
  summarizeVariants,
  type WeightedArchetypeSummary,
} from "../../apps/ingest/src/scripts/meta-analysis.js";
import { type FetchDecklistResult, fetchDecklists } from "../lib/meta-bq.js";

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

export function formatFooter(result: FetchDecklistResult, windowDays: number): string {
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

export function renderTopTable(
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

export const handleMetaError = (err: unknown) =>
  Effect.sync(() => {
    console.error(String(err));
    process.exitCode = 1;
  });

// --- Subcommand: top ---

export interface MetaTopOptions {
  readonly json: boolean;
  readonly limit: number;
  readonly raw: boolean;
  readonly window: number;
}

export const runMetaTop = (
  { json, limit, raw, window }: MetaTopOptions,
  fetch: typeof fetchDecklists = fetchDecklists,
): Effect.Effect<void> =>
  Effect.tryPromise({
    catch: (err) => new Error(`Failed to fetch meta: ${String(err)}`),
    try: async () => {
      const result = await fetch({ windowDays: window });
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
  }).pipe(Effect.catchAll(handleMetaError));

export const metaTopCommand = Command.make(
  "top",
  { json: jsonOption, limit: limitOption, raw: rawOption, window: windowOption },
).pipe(
  Command.withDescription("Show top archetypes (prestige-weighted by default)"),
  Command.withHandler((options) => runMetaTop(options)),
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

export interface MetaStaplesOptions {
  readonly json: boolean;
  readonly threshold: number;
  readonly tier1: number;
  readonly window: number;
}

export const runMetaStaples = (
  { json, threshold, tier1, window }: MetaStaplesOptions,
  fetch: typeof fetchDecklists = fetchDecklists,
): Effect.Effect<void> =>
  Effect.tryPromise({
    catch: (err) => new Error(`Failed to fetch meta: ${String(err)}`),
    try: async () => {
      const result = await fetch({ windowDays: window });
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
  }).pipe(Effect.catchAll(handleMetaError));

export const metaStaplesCommand = Command.make(
  "staples",
  {
    json: jsonOption,
    threshold: thresholdOption,
    tier1: tier1Option,
    window: windowOption,
  },
).pipe(
  Command.withDescription("Cards appearing in >= threshold of tier-1 decks"),
  Command.withHandler((options) => runMetaStaples(options)),
);

// --- Subcommand: archetype ---

const archetypeArg = Args.text({ name: "name" }).pipe(
  Args.withDescription("Archetype name (case-insensitive substring match)"),
);

export interface PlacementEntry {
  eventType?: string;
  placement: number;
  tournamentName?: string;
}

export function summarizeArchetype(decks: Decklist[]): {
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
    other: 0,
    "top-4": 0,
    "top-8": 0,
    "top-32": 0,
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

export const metaArchetypeCommand = Command.make(
  "archetype",
  {
    card: Options.text("card").pipe(
      Options.optional,
      Options.withDescription(
        "If set, report card-inclusion stats for this exact card name (case-insensitive) against the filtered cohort instead of the default archetype summary",
      ),
    ),
    json: jsonOption,
    name: archetypeArg,
    requires: Options.text("requires").pipe(
      Options.repeated,
      Options.withDescription(
        "Escape hatch: AND-filter to lists containing ALL named Pokémon (substring match). Use for unclassified cohorts Limitless has not sub-tagged (e.g. --requires 'Iron Hands' for Miraidon Box).",
      ),
    ),
    variant: Options.text("variant").pipe(
      Options.optional,
      Options.withDescription(
        "Filter to an exact Limitless variant name (e.g. 'Dragapult Dusknoir'). Overrides the archetype substring — use `pnpm ops meta variants <archetype>` first to see valid names.",
      ),
    ),
    window: windowOption,
  },
).pipe(
  Command.withDescription("Deep-dive on a single archetype (with optional variant + card-inclusion filters)"),
  Command.withHandler(({ card, json, name, requires, variant, window }) =>
    Effect.tryPromise({
      catch: (err) => new Error(`Failed to fetch meta: ${String(err)}`),
      try: async () => {
        const result = await fetchDecklists({ windowDays: window });
        const needle = name.toLowerCase();
        let matched = result.decklists.filter((d) =>
          d.archetype.toLowerCase().includes(needle),
        );
        // Variant filter narrows the cohort further using Limitless's fine label.
        if (variant._tag === "Some") {
          matched = filterByVariant(matched, variant.value);
        }
        // Required-Pokemon filter is the escape hatch for unclassified rows.
        if (requires.length > 0) {
          matched = filterByRequiredPokemon(matched, requires);
        }
        if (matched.length === 0) {
          console.error(`No decks matched archetype="${name}"${variant._tag === "Some" ? ` variant="${variant.value}"` : ""}${requires.length > 0 ? ` requires=${JSON.stringify(requires)}` : ""} in the last ${window}d.`);
          console.error(`Try: pnpm ops meta variants ${name} --window ${window}`);
          process.exitCode = 1;
          return;
        }

        // Card-inclusion path: report which lists run a specific card and how many copies.
        if (card._tag === "Some") {
          const inclusion = computeCardInclusion(matched, card.value);
          if (json) {
            console.log(
              JSON.stringify(
                {
                  filter: { archetype: name, requires, variant: variant._tag === "Some" ? variant.value : null },
                  inclusion,
                  latestIngest: result.latestIngest,
                  windowDays: window,
                },
                null,
                2,
              ),
            );
          } else {
            const variantLabel = variant._tag === "Some" ? ` variant="${variant.value}"` : "";
            const requiresLabel = requires.length > 0 ? ` requires=${requires.join("+")}` : "";
            console.log(`\nCohort: archetype~${name}${variantLabel}${requiresLabel} — ${inclusion.totalLists} decklists`);
            const pct = inclusion.totalLists === 0 ? 0 : (inclusion.listsIncluding / inclusion.totalLists) * 100;
            console.log(
              `\n"${inclusion.cardName}" inclusion:` +
                `\n  Lists running ≥1:   ${inclusion.listsIncluding} / ${inclusion.totalLists}  (${pct.toFixed(1)}%)` +
                `\n  Avg copies (all):   ${inclusion.avgCopiesAll.toFixed(2)}` +
                `\n  Avg copies (users): ${inclusion.avgCopiesUsers.toFixed(2)}`,
            );
            if (inclusion.includers.length > 0) {
              console.log(`\nLists that DO run it (best placements first):`);
              for (const inc of inclusion.includers.slice(0, 30)) {
                const t = inc.tournamentName ?? "(unknown tournament)";
                console.log(`  ${inc.copies}x  pl=${rpad(String(inc.placement ?? "?"), 4)}  ${t}`);
              }
              if (inclusion.includers.length > 30) {
                console.log(`  … +${inclusion.includers.length - 30} more`);
              }
            }
            console.log(formatFooter(result, window));
          }
          return;
        }

        // Default: archetype summary (unchanged behaviour).
        const distinctArchetypes = Array.from(new Set(matched.map((d) => d.archetype)));
        const summary = summarizeArchetype(matched);
        if (json) {
          console.log(
            JSON.stringify(
              {
                filter: { requires, variant: variant._tag === "Some" ? variant.value : null },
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

// --- Subcommand: variants ---

export const metaVariantsCommand = Command.make(
  "variants",
  { json: jsonOption, name: archetypeArg, window: windowOption },
).pipe(
  Command.withDescription(
    "Enumerate Limitless variants for an archetype in the window — sanity-check the cohort before running card-inclusion queries",
  ),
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
          process.exitCode = 1;
          return;
        }
        const variants = summarizeVariants(matched);
        if (json) {
          console.log(
            JSON.stringify(
              {
                latestIngest: result.latestIngest,
                query: name,
                totalMatched: matched.length,
                variants,
                windowDays: window,
              },
              null,
              2,
            ),
          );
        } else {
          console.log(`\n${matched.length} decklists matching archetype~${name}\n`);
          console.log(`${pad("Variant", 40)} ${rpad("Count", 7)}  Best placement`);
          console.log("─".repeat(70));
          for (const v of variants) {
            console.log(
              `${pad(v.variantName, 40)} ${rpad(String(v.count), 7)}  ${v.bestPlacement === null ? "—" : String(v.bestPlacement)}`,
            );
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
  Command.withSubcommands([
    metaTopCommand,
    metaStaplesCommand,
    metaArchetypeCommand,
    metaVariantsCommand,
  ]),
);
