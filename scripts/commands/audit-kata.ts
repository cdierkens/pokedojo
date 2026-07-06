/**
 * `pnpm ops audit-kata [glob]` — Ground kata content in real card + meta data.
 *
 * For each kata file:
 *   1. Extract card mentions from statements + explanations
 *   2. For each mention: look up card in Firestore CardRepository (source of truth)
 *   3. Cross-check against tier-1 decklists (last 90 days) for meta relevance
 *   4. Emit findings: ✓ meta-relevant, ⚠ low usage, ✗ never seen
 *
 * A kata with zero extracted mentions is flagged too — it probably cites
 * rotated cards (not in the standard corpus) or is purely abstract.
 *
 * Examples:
 *   pnpm ops audit-kata                                      # all katas
 *   pnpm ops audit-kata packages/db/src/seed/katas/rules-*   # glob
 *   pnpm ops audit-kata --json                               # machine-readable
 */
/* eslint-disable no-console */
import { readFileSync } from "node:fs";
import { globSync } from "node:fs";
import { relative } from "node:path";

import { Args, Command, Options } from "@effect/cli";
import { CardRepositoryLive } from "@pokedojo/db";
import { CardRepository, extractCardMentions } from "@pokedojo/logic";
import { Effect } from "effect";

import { fetchDecklists } from "../lib/meta-bq.js";

// ---------------------------------------------------------------------------
// CLI shape
// ---------------------------------------------------------------------------

const globArg = Args.text({ name: "glob" }).pipe(
  Args.withDescription("Kata file glob (defaults to all katas)"),
  Args.optional,
);

const windowOption = Options.integer("window").pipe(
  Options.withAlias("w"),
  Options.withDefault(90),
  Options.withDescription("Meta lookback window in days (default: 90)"),
);

const jsonOption = Options.boolean("json").pipe(
  Options.withDefault(false),
  Options.withDescription("Emit JSON"),
);

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface KataFinding {
  metaInclusionPct: number;
  metaTier: "high" | "low" | "medium" | "none";
  name: string;
  tournamentAppearances: number;
}

interface KataReport {
  file: string;
  findings: KataFinding[];
  warnings: string[];
}

// ---------------------------------------------------------------------------
// Analysis
// ---------------------------------------------------------------------------

function tierFor(pct: number): KataFinding["metaTier"] {
  if (pct === 0) return "none";
  if (pct < 2) return "low";
  if (pct < 10) return "medium";
  return "high";
}

function symbolFor(tier: KataFinding["metaTier"]): string {
  return { high: "✓", low: "⚠", medium: "•", none: "✗" }[tier];
}

// ---------------------------------------------------------------------------
// Handler
// ---------------------------------------------------------------------------

const DEFAULT_GLOB = "packages/db/src/seed/katas/*.ts";

export const auditKataCommand = Command.make(
  "audit-kata",
  { glob: globArg, json: jsonOption, window: windowOption },
).pipe(
  Command.withDescription("Audit kata files against real card text and prestige-weighted meta"),
  Command.withHandler(({ glob, json, window }) =>
    Effect.gen(function* () {
      const pattern = glob._tag === "Some" ? glob.value : DEFAULT_GLOB;

      const files = globSync(pattern).filter((f) => !f.endsWith("index.ts") && !f.endsWith(".test.ts"));
      if (files.length === 0) {
        console.error(`No kata files matched: ${pattern}`);
        process.exitCode = 1;
        return;
      }

      // Load full standard-legal card name corpus (Firestore, via repo)
      const repo = yield* CardRepository;
      const standardNames = yield* repo.getAllStandardCardNames();

      // Load prestige-weighted decklists in one BQ round-trip (documented exception)
      const decklists = yield* Effect.tryPromise({
        catch: (err) => new Error(`Failed to fetch decklists: ${String(err)}`),
        try: () => fetchDecklists({ windowDays: window }),
      });

      const totalDecks = decklists.decklists.length;
      // Precompute per-name inclusion counts
      const inclusionCount = new Map<string, number>();
      for (const deck of decklists.decklists) {
        const namesInDeck = new Set(deck.cards.map((c) => c.name));
        for (const name of namesInDeck) {
          inclusionCount.set(name, (inclusionCount.get(name) ?? 0) + 1);
        }
      }

      const reports: KataReport[] = [];
      for (const file of files) {
        const text = readFileSync(file, "utf8");
        const mentions = extractCardMentions(text, standardNames);
        const warnings: string[] = [];

        if (mentions.length === 0) {
          warnings.push(
            "No standard-legal card names extracted. May cite rotated cards or be abstract.",
          );
        }

        const findings: KataFinding[] = mentions.map((name) => {
          const count = inclusionCount.get(name) ?? 0;
          const pct = totalDecks === 0 ? 0 : (count / totalDecks) * 100;
          return {
            metaInclusionPct: Number(pct.toFixed(2)),
            metaTier: tierFor(pct),
            name,
            tournamentAppearances: count,
          };
        });

        reports.push({ file: relative(process.cwd(), file), findings, warnings });
      }

      if (json) {
        console.log(
          JSON.stringify(
            {
              generatedAt: new Date().toISOString(),
              reports,
              totalDecklists: totalDecks,
              windowDays: window,
            },
            null,
            2,
          ),
        );
        return;
      }

      console.log(
        `Audited ${files.length} kata(s) against ${totalDecks} decklists (last ${window}d)\n`,
      );
      for (const r of reports) {
        console.log(`━━━ ${r.file}`);
        if (r.findings.length === 0) {
          console.log("  (no card mentions extracted)");
        } else {
          for (const f of r.findings) {
            console.log(
              `  ${symbolFor(f.metaTier)} ${f.name.padEnd(30)}` +
                ` ${f.metaInclusionPct.toString().padStart(5)}%` +
                ` (${f.tournamentAppearances}/${totalDecks} decks)`,
            );
          }
        }
        for (const w of r.warnings) console.log(`  ⚠ ${w}`);
        console.log("");
      }

      const totalWarnings = reports.reduce((s, r) => s + r.warnings.length, 0);
      const totalNone = reports
        .flatMap((r) => r.findings)
        .filter((f) => f.metaTier === "none").length;
      console.log(
        `Summary: ${reports.length} katas, ${totalNone} zero-meta mentions, ${totalWarnings} warnings`,
      );
    }).pipe(
      Effect.provide(CardRepositoryLive),
      Effect.catchAll((err) =>
        Effect.sync(() => {
          console.error(String(err));
          process.exitCode = 1;
        }),
      ),
    ),
  ),
);
