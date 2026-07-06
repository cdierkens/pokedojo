/**
 * `pnpm ops cards <name>` — Look up printed card text from the Firestore
 * card registry (populated by the tcgdex → card-normalizer transformer).
 *
 * This is the source of truth for card text. NEVER remember card effects from
 * training data — always run this command (or use `CardRepository` / `CardSearch`
 * in code). See `agent-patterns/reading-data.md`.
 *
 * Examples:
 *   pnpm ops cards Munkidori
 *   pnpm ops cards "Boss's Orders"
 *   pnpm ops cards Dragapult --all              # include all printings (not just latest)
 *   pnpm ops cards Munkidori --json             # machine-readable
 */
/* eslint-disable no-console */
import { Args, Command, Options } from "@effect/cli";
import {
  CardRepositoryLive,
  CardSearch,
  CardSearchLive,
  type CardSearchResult,
} from "@pokedojo/db";
import { Effect, Layer } from "effect";

// ---------------------------------------------------------------------------
// CLI shape
// ---------------------------------------------------------------------------

const needleArg = Args.text({ name: "name" }).pipe(
  Args.withDescription("Card name (fuzzy token match, case-insensitive)"),
);

const allOption = Options.boolean("all").pipe(
  Options.withDefault(false),
  Options.withDescription("Show every printing (default: dedupe to newest per name)"),
);

const exactOption = Options.boolean("exact").pipe(
  Options.withDefault(false),
  Options.withDescription("Require exact name match after search"),
);

const jsonOption = Options.boolean("json").pipe(
  Options.withDefault(false),
  Options.withDescription("Emit JSON"),
);

// ---------------------------------------------------------------------------
// Query
// ---------------------------------------------------------------------------

const STOP = new Set([
  "a", "an", "and", "are", "as", "at", "be", "but", "by", "for", "from",
  "has", "have", "in", "is", "it", "its", "of", "on", "or", "that", "the",
  "this", "to", "was", "with", "you", "your", "s",
]);

/** Tokenize the same way the normalizer does — lowercased alphanumeric, stop-words stripped. */
function tokenize(input: string): string[] {
  return input
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 0 && !STOP.has(t));
}

/**
 * Dedupe printings to one row per canonical card name, preferring the
 * highest regulation mark (newest legal), then setName as tiebreaker.
 */
function keepLatestPerName(results: readonly CardSearchResult[]): CardSearchResult[] {
  const byName = new Map<string, CardSearchResult>();
  for (const r of results) {
    const existing = byName.get(r.name);
    if (!existing) {
      byName.set(r.name, r);
      continue;
    }
    const a = r.regulationMark ?? "";
    const b = existing.regulationMark ?? "";
    if (a > b || (a === b && r.setName > existing.setName)) {
      byName.set(r.name, r);
    }
  }
  return Array.from(byName.values()).sort((a, b) => a.name.localeCompare(b.name));
}

// ---------------------------------------------------------------------------
// Format
// ---------------------------------------------------------------------------

function formatCard(card: CardSearchResult): string {
  const lines: string[] = [];
  const hp = card.hp === null ? "" : ` — ${card.hp} HP`;
  const kind = card.stage === null
    ? (card.category ?? "Card")
    : `${card.stage} ${card.category ?? "Pokémon"}`;
  const types = card.types === null || card.types.length === 0 ? "" : ` [${card.types.join("/")}]`;
  const reg = card.regulationMark === null ? "" : ` — Reg ${card.regulationMark}`;
  const set = card.setName === "" ? "" : ` — ${card.setName}`;
  lines.push(`${card.name}${hp} — ${kind}${types}${reg}${set}`);

  if (card.effect !== null) lines.push(`  Effect: ${card.effect}`);

  for (const a of card.abilities ?? []) {
    const kindLabel = a.type ?? "Ability";
    lines.push(`  ${kindLabel} — ${a.name ?? "?"}: ${a.effect ?? ""}`);
  }

  for (const atk of card.attacks ?? []) {
    const cost = (atk.cost ?? []).join(" / ") || "—";
    const dmg = atk.damage === undefined || atk.damage === "" ? "—" : atk.damage;
    const eff = atk.effect === undefined || atk.effect === "" ? "" : ` — ${atk.effect}`;
    lines.push(`  Attack — ${atk.name ?? "?"}  [${cost}]  ${dmg}${eff}`);
  }

  if (card.weaknesses !== null && card.weaknesses.length > 0) {
    const w = card.weaknesses.map((x) => `${x.type ?? "?"} ${x.value ?? ""}`).join(", ");
    lines.push(`  Weakness: ${w}`);
  }
  if (card.retreat !== null) lines.push(`  Retreat: ${card.retreat}`);

  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Handler
// ---------------------------------------------------------------------------

const CardsLayer = Layer.mergeAll(CardSearchLive, CardRepositoryLive);

export const cardsCommand = Command.make(
  "cards",
  { all: allOption, exact: exactOption, json: jsonOption, name: needleArg },
).pipe(
  Command.withDescription("Look up printed card text from the Firestore card registry"),
  Command.withHandler(({ all, exact, json, name }) =>
    Effect.gen(function* () {
      const search = yield* CardSearch;

      const tokens = tokenize(name);
      if (tokens.length === 0) {
        console.error(`No searchable tokens in "${name}".`);
        process.exitCode = 1;
        return;
      }

      const raw = yield* search.searchByTokens(tokens, { limit: 200 });

      const filtered = exact
        ? raw.filter((c) => c.name.toLowerCase() === name.toLowerCase())
        : raw;

      const shown = all ? [...filtered].sort((a, b) => a.name.localeCompare(b.name)) : keepLatestPerName(filtered);

      if (json) {
        console.log(JSON.stringify({ query: name, results: shown }, null, 2));
        return;
      }

      if (shown.length === 0) {
        console.error(`No card matched "${name}".`);
        process.exitCode = 1;
        return;
      }

      for (const c of shown) console.log(formatCard(c) + "\n");
      if (shown.length > 1 && !all) {
        console.log(`— ${shown.length} match(es). Use --all to see every printing, --exact to filter by exact name.`);
      }
    }).pipe(
      Effect.provide(CardsLayer),
      Effect.catchAll((err) =>
        Effect.sync(() => {
          console.error(String(err));
          process.exitCode = 1;
        }),
      ),
    ),
  ),
);
