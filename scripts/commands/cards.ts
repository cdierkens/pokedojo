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
 *   pnpm ops cards --id SSP-076                 # unambiguous lookup by set + number
 *   pnpm ops cards --id TEF:114                 # colon or dash both work
 */
import { Args, Command, Options } from "@effect/cli";
import {
  ArchetypeProfileQueriesLayer,
  CardFunctionClassifier,
  CardFunctionClassifierLive,
  CardFunctionQueries,
  CardFunctionQueriesLayer,
  CardFunctionQueryParserLive,
  CardFunctionSearch,
  CardFunctionSearchLive,
  CardRepositoryLayer,
  CardSearch,
  CardSearchLive,
  type CardSearchResult,
  EmbeddingIndexLive,
  FirestoreClient,
  FirestoreClientLive,
  makeFirestoreReclassifyStore,
  reclassifyStandardPool,
  runCardFunctionEval,
  VertexAiLive,
  VertexAiService,
} from "@pokedojo/db";
import { LOW_CONFIDENCE_THRESHOLD } from "@pokedojo/types";
import { Effect, Layer, Option } from "effect";

// ---------------------------------------------------------------------------
// CLI shape
// ---------------------------------------------------------------------------

const needleArg = Args.text({ name: "name" }).pipe(
  Args.withDescription("Card name (fuzzy token match, case-insensitive). Omit when using --id."),
  Args.optional,
);

const idOption = Options.text("id").pipe(
  Options.optional,
  Options.withDescription(
    "Look up a specific printing by set + collector number (e.g. SSP-076, TEF:114). Bypasses fuzzy search.",
  ),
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

const reviewFunctionsOption = Options.boolean("review-functions").pipe(
  Options.withDefault(false),
  Options.withDescription("List card function classifications with low-confidence tags for review"),
);

const evalFunctionsOption = Options.boolean("eval-functions").pipe(
  Options.withDefault(false),
  Options.withDescription("Run the card function classifier against the golden eval set"),
);

const reclassifyFunctionsOption = Options.boolean("reclassify-functions").pipe(
  Options.withDefault(false),
  Options.withDescription("Bulk reclassify the Standard card pool (overwrites llm tags, skips manual/seed)"),
);

const reclassifyLimitOption = Options.integer("limit").pipe(
  Options.optional,
  Options.withDescription("Reclassify at most N cards (for --reclassify-functions)"),
);

const reclassifyResumeOption = Options.boolean("resume").pipe(
  Options.withDefault(false),
  Options.withDescription("Resume --reclassify-functions from the persisted cursor"),
);

const searchFunctionsOption = Options.text("search-functions").pipe(
  Options.optional,
  Options.withDescription("Search cards by function (e.g. 'what heals a big ex')"),
);

// ---------------------------------------------------------------------------
// Query
// ---------------------------------------------------------------------------

const STOP = new Set([
  "a", "an", "and", "are", "as", "at", "be", "but", "by", "for", "from",
  "has", "have", "in", "is", "it", "its", "of", "on", "or", "s", "that",
  "the", "this", "to", "was", "with", "you", "your",
]);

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
  if (card.evolveFrom !== null) lines.push(`  Evolves from: ${card.evolveFrom}`);
  if (card.trainerType !== null) lines.push(`  Trainer: ${card.trainerType}`);
  if (card.energyType !== null) lines.push(`  Energy: ${card.energyType}`);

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

/** Tokenize the same way the normalizer does — lowercased alphanumeric, stop-words stripped. */
function tokenize(input: string): string[] {
  return input
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 0 && !STOP.has(t));
}

// ---------------------------------------------------------------------------
// Handler
// ---------------------------------------------------------------------------

const SearchLive = CardFunctionSearchLive.pipe(
  Layer.provide(CardFunctionQueriesLayer),
  Layer.provide(EmbeddingIndexLive),
  Layer.provide(ArchetypeProfileQueriesLayer),
  Layer.provide(CardFunctionQueryParserLive),
  Layer.provide(CardRepositoryLayer),
  Layer.provide(CardSearchLive),
  Layer.provide(VertexAiLive),
  Layer.provide(FirestoreClientLive),
);

const ClassifierLive = Layer.provide(
  CardFunctionClassifierLive,
  Layer.mergeAll(FirestoreClientLive, VertexAiLive, CardSearchLive),
);

const CardsLayer = Layer.mergeAll(
  SearchLive,
  CardSearchLive,
  CardFunctionQueriesLayer,
  VertexAiLive,
  ClassifierLive,
  FirestoreClientLive,
);

/**
 * Parse `--id` values like "SSP-076", "SSP:76", or "ssp-076" into candidate
 * Firestore doc IDs. Try a few padding widths since the collector-number
 * padding is per-set (usually 3, sometimes 2 for older sets).
 */
function candidateDocIds(raw: string): string[] {
  const trimmed = raw.trim().toUpperCase();
  const match = /^([A-Z0-9]+)[-:](\d+[A-Z]?)$/.exec(trimmed);
  if (match === null) return [trimmed];
  const [, setCode, localRaw] = match;
  const numericPart = /^(\d+)([A-Z]?)$/.exec(localRaw!);
  if (numericPart === null) return [`${setCode}-${localRaw}`];
  const [, digits, suffix] = numericPart;
  const asIs = `${setCode}-${digits}${suffix ?? ""}`;
  const seen = new Set<string>([asIs]);
  const out = [asIs];
  for (const width of [3, 2, 4]) {
    const padded = `${setCode}-${digits!.padStart(width, "0")}${suffix ?? ""}`;
    if (!seen.has(padded)) {
      seen.add(padded);
      out.push(padded);
    }
  }
  return out;
}

export const cardsCommand = Command.make(
  "cards",
  { all: allOption, evalFunctions: evalFunctionsOption, exact: exactOption, id: idOption, json: jsonOption, limit: reclassifyLimitOption, name: needleArg, reclassifyFunctions: reclassifyFunctionsOption, resume: reclassifyResumeOption, reviewFunctions: reviewFunctionsOption, searchFunctions: searchFunctionsOption },
).pipe(
  Command.withDescription("Look up printed card text from the Firestore card registry"),
  Command.withHandler(({ all, evalFunctions, exact, id, json, limit, name, reclassifyFunctions, resume, reviewFunctions, searchFunctions }) =>
    Effect.gen(function* () {
      const search = yield* CardSearch;

      // --- Bulk reclassification --------------------------------------------
      if (reclassifyFunctions) {
        const { db } = yield* FirestoreClient;
        const classifier = yield* CardFunctionClassifier;
        const store = makeFirestoreReclassifyStore(db);
        const result = yield* reclassifyStandardPool(store, classifier, {
          limit: Option.getOrUndefined(limit),
          resume,
        });
        console.log(`Reclassified ${result.processed} card(s) (${result.failed.length} failed).`);
        if (result.failed.length > 0) {
          console.log(`Failed: ${result.failed.join(", ")}`);
        }
        return;
      }

      // --- Function eval loop ------------------------------------------------
      if (evalFunctions) {
        const vertex = yield* VertexAiService;
        const results = yield* runCardFunctionEval(search, vertex);
        let anyFailed = false;
        for (const r of results) {
          const status = r.passed ? "PASS" : "FAIL";
          const detail = r.passed ? "" : ` — ${r.message ?? ""}`;
          console.log(`${status} ${r.cardId}: expected=[${r.expected.join(", ")}] actual=[${r.actual.join(", ")}]${detail}`);
          if (!r.passed) anyFailed = true;
        }
        if (anyFailed) process.exitCode = 1;
        return;
      }

      // --- Function review loop ----------------------------------------------
      if (reviewFunctions) {
        const queries = yield* CardFunctionQueries;
        const docs = yield* queries.listLowConfidence(LOW_CONFIDENCE_THRESHOLD, 100);
        if (docs.length === 0) {
          console.log("No low-confidence classifications to review.");
          return;
        }
        for (const doc of docs) {
          console.log(`\n${doc.cardId}`);
          for (const e of doc.entries) {
            const flag = e.confidence < LOW_CONFIDENCE_THRESHOLD ? "  [LOW CONFIDENCE]" : "";
            console.log(`  ${e.primary ? "*" : " "} ${e.function} (${e.source}) target=${e.target ?? "-"} scope=${e.scope ?? "-"} strength=${e.strength.toFixed(2)} conf=${e.confidence.toFixed(2)}${flag}`);
          }
        }
        return;
      }

      // --- Function search ---------------------------------------------------
      if (Option.isSome(searchFunctions)) {
        const search = yield* CardFunctionSearch;
        const results = yield* search.search({ limit: 20, text: searchFunctions.value });
        if (json) {
          console.log(JSON.stringify({ query: searchFunctions.value, results }, null, 2));
          return;
        }
        if (results.length === 0) {
          console.error(`No cards matched "${searchFunctions.value}".`);
          process.exitCode = 1;
          return;
        }
        for (const r of results) {
          const badges = r.matchedEntries.map((e) => `${e.primary ? "★" : ""}${e.function}`).join(", ");
          const usage = r.matchedArchetypes.length > 0
            ? ` — in ${r.matchedArchetypes.map((a) => `${a.archetype} ${Math.round(a.inclusion * 100)}%`).join(", ")}`
            : "";
          console.log(`${r.name} (${r.cardId}) — score ${r.score.toFixed(3)}${usage}\n  ${badges}`);
        }
        return;
      }

      // --- ID-based lookup: unambiguous, resolves a single printing --------
      if (Option.isSome(id)) {
        const candidates = candidateDocIds(id.value);
        let found: CardSearchResult | null = null;
        for (const docId of candidates) {
          const hit = yield* search.getByDocId(docId);
          if (hit !== null) {
            found = hit;
            break;
          }
        }

        if (found === null) {
          console.error(`No card matched --id "${id.value}" (tried: ${candidates.join(", ")}).`);
          process.exitCode = 1;
          return;
        }

        if (json) {
          console.log(JSON.stringify({ id: id.value, result: found }, null, 2));
          return;
        }

        console.log(formatCard(found));
        return;
      }

      // --- Name-based fuzzy search -----------------------------------------
      if (Option.isNone(name)) {
        console.error("Usage: pnpm ops cards <name> | pnpm ops cards --id <set>-<number>");
        process.exitCode = 1;
        return;
      }
      const query = name.value;

      const tokens = tokenize(query);
      if (tokens.length === 0) {
        console.error(`No searchable tokens in "${query}".`);
        process.exitCode = 1;
        return;
      }

      const raw = yield* search.searchByTokens(tokens, { limit: 200 });

      const filtered = exact
        ? raw.filter((c) => c.name.toLowerCase() === query.toLowerCase())
        : raw;

      const shown = all ? [...filtered].sort((a, b) => a.name.localeCompare(b.name)) : keepLatestPerName(filtered);

      if (json) {
        console.log(JSON.stringify({ query, results: shown }, null, 2));
        return;
      }

      if (shown.length === 0) {
        console.error(`No card matched "${query}".`);
        process.exitCode = 1;
        return;
      }

      for (const c of shown) console.log(formatCard(c) + "\n");
      if (shown.length > 1 && !all) {
        console.log(`— ${shown.length} match(es). Use --all to see every printing, --exact to filter by exact name, or --id <set>-<number> for unambiguous lookup.`);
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
