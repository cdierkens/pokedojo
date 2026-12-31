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
 *   pnpm ops cards --id sv08-076                # unambiguous lookup by doc id
 *   pnpm ops cards --id SSP-076                 # or by TCG Live set code + number
 *   pnpm ops cards --id TEF:114                 # colon or dash both work
 */
import { Args, Command, Options } from "@effect/cli";
import {
  CardFunctionClassifier,
  CardFunctionClassifierLive,
  CardFunctionQueries,
  CardFunctionQueriesLayer,
  CardFunctionSearch,
  CardFunctionSearchLive,
  CardSearch,
  CardSearchLive,
  type CardSearchResult,
  FirestoreClient,
  FirestoreClientLive,
  makeFirestoreReclassifyStore,
  reclassifyPool,
  runCardFunctionEval,
  VertexAiLive,
  VertexAiService,
} from "@pokedojo/db";
import { type FacetSpec, isKnownRuleset, RULESETS } from "@pokedojo/logic";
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
  Options.withDescription("Force-reclassify every legal card in --ruleset (overwrites llm tags, skips manual/seed)"),
);

const onlyEmptyOption = Options.boolean("only-empty").pipe(
  Options.withDefault(false),
  Options.withDescription("With --reclassify-functions, only reclassify legal cards whose cached entries are empty"),
);

const rulesetOption = Options.choice("ruleset", RULESETS).pipe(
  Options.optional,
  Options.withDescription("Ruleset whose legal pool to search or reclassify (default: standard)"),
);

/** Compatibility alias for scripts written before the ruleset rename. */
const formatOption = Options.choice("format", RULESETS).pipe(
  Options.optional,
  Options.withDescription("Compatibility alias for --ruleset"),
);

const reclassifyLimitOption = Options.integer("limit").pipe(
  Options.optional,
  Options.withDescription("Reclassify at most N cards (for --reclassify-functions)"),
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
// Ruleset
// ---------------------------------------------------------------------------

/** Tokenize the same way the normalizer does — lowercased alphanumeric, stop-words stripped. */
function tokenize(input: string): string[] {
  return input
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 1 && !STOP.has(t));
}

// ---------------------------------------------------------------------------
// Handler
// ---------------------------------------------------------------------------

const ClassifierLive = Layer.provide(
  CardFunctionClassifierLive,
  Layer.mergeAll(FirestoreClientLive, VertexAiLive, CardSearchLive),
);

const CardsLayer = Layer.mergeAll(
  CardFunctionSearchLive,
  CardSearchLive,
  CardFunctionQueriesLayer,
  VertexAiLive,
  ClassifierLive,
  FirestoreClientLive,
);

/**
 * Parse `--id` as a TCG Live ref ("SSP-076", "SSP:76", "ssp 76") into
 * `{ setCode, collectorNumber }`. Doc ids are tried verbatim first, so this
 * only runs when no doc matched.
 */
function parseLiveRef(raw: string): null | { readonly collectorNumber: string; readonly setCode: string } {
  const match = /^([A-Za-z0-9]+)[-: ](\d+[A-Za-z]?)$/.exec(raw.trim());
  if (match === null) return null;
  const [, setCode, local] = match;
  const collectorNumber = local!.replace(/^0+(?=\d)/, "");
  return { collectorNumber, setCode: setCode!.toUpperCase() };
}

export const cardsCommand = Command.make(
  "cards",
  { all: allOption, evalFunctions: evalFunctionsOption, exact: exactOption, format: formatOption, id: idOption, json: jsonOption, limit: reclassifyLimitOption, name: needleArg, onlyEmpty: onlyEmptyOption, reclassifyFunctions: reclassifyFunctionsOption, reviewFunctions: reviewFunctionsOption, ruleset: rulesetOption, searchFunctions: searchFunctionsOption },
).pipe(
  Command.withDescription("Look up printed card text from the Firestore card registry"),
  Command.withHandler(({ all, evalFunctions, exact, format, id, json, limit, name, onlyEmpty, reclassifyFunctions, reviewFunctions, ruleset, searchFunctions }) =>
    Effect.gen(function* () {
      const search = yield* CardSearch;
      const candidateRuleset = Option.getOrElse(ruleset, () => Option.getOrElse(format, () => "standard"));
      const selectedRuleset = isKnownRuleset(candidateRuleset) ? candidateRuleset : "standard";

      // --- Bulk reclassification --------------------------------------------
      if (reclassifyFunctions) {
        const classifier = yield* CardFunctionClassifier;

        if (Option.isSome(id)) {
          const cardId = id.value.trim();
          if (onlyEmpty) {
            const queries = yield* CardFunctionQueries;
            const existing = yield* queries.getForCard(cardId);
            if (existing === null || existing.entries.length > 0) {
              console.log(`Skipped ${cardId}: no empty cached function doc.`);
              return;
            }
          }
          const entries = yield* classifier.reclassify(cardId);
          console.log(`Reclassified ${cardId}: ${entries.length} entr${entries.length === 1 ? "y" : "ies"}.`);
          return;
        }

        const { db } = yield* FirestoreClient;
        const store = makeFirestoreReclassifyStore(db);
        const result = yield* reclassifyPool(selectedRuleset, store, classifier, {
          limit: Option.getOrUndefined(limit),
          onlyEmpty,
        });
        const scope = onlyEmpty ? " empty-classified" : "";
        console.log(`Reclassified ${result.processed}${scope} ${selectedRuleset} card(s) (${result.failed.length} failed).`);
        if (result.failed.length > 0) {
          console.log(`Failed: ${result.failed.join(", ")}`);
        }
        return;
      }

      if (onlyEmpty) {
        console.error("--only-empty requires --reclassify-functions.");
        process.exitCode = 1;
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
        const { results, textFacets, totalMatching } = yield* search.search({ limit: 20, ruleset: selectedRuleset, text: searchFunctions.value }, { ip: "cli", now: Date.now(), uid: null });
        if (json) {
          console.log(JSON.stringify({ query: searchFunctions.value, results, ruleset: selectedRuleset, textFacets: facetsToJson(textFacets), totalMatching }, null, 2));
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
        console.log(`Showing ${results.length} of ${totalMatching} ${selectedRuleset} card(s).`);
        return;
      }

      // --- ID-based lookup: unambiguous, resolves a single printing --------
      if (Option.isSome(id)) {
        let found = yield* search.getByDocId(id.value.trim());
        const liveRef = found === null ? parseLiveRef(id.value) : null;
        if (found === null && liveRef !== null) {
          found = yield* search.getByRef(liveRef);
        }

        if (found === null) {
          const tried = liveRef === null ? id.value.trim() : `${id.value.trim()} or Live ref ${liveRef.setCode} ${liveRef.collectorNumber}`;
          console.error(`No card matched --id "${id.value}" (tried doc id ${tried}).`);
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

/** Sets don't serialize; expand them for --json output. */
function facetsToJson(facets: FacetSpec): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(facets)) {
    out[key] = value instanceof Set ? [...value] : value;
  }
  return out;
}
