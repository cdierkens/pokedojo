# Card Function Search Repair — classifier accuracy + retrieval behavior

**Status:** Draft (post-grilling, pressure-tested)
**Date:** 2026-08-22
**Supersedes/extends:** `2026-08-18-card-function-search.md`

## Problem

The card-function search works end-to-end but returns wrong, empty, or
arbitrarily-ranked results. Root cause is **two compounding layers**:

1. **Data quality** — the classifier hallucinates tags because its prompt
   injects only the bare 16-verb list, not the per-verb semantics the spec
   already defines (`2026-08-18-card-function-search.md` §Taxonomy). It has no
   `snipe` verb, so single-target bench damage ("Cruel Arrow") gets crammed
   into `gust`.
2. **Retrieval** — a missing-`freeTextForVector` fallback disables dense+sparse
   for many queries, collapsing all candidates to an identical fused score and
   leaving ranking to Firestore doc-ID order.

Confirmed live on 2026-08-22 (query `"gusting for exempla"`):

- `Fezandipiti ex` tagged `gust(attack) t=opponent's pokemon` — fabricated; the
  card's "Cruel Arrow" is single-target bench damage, not a forced switch.
- All 19 "gust" results scored exactly `0.500` — a tie, so the first doc-ID
  (`ASC-142`) floated to #1 for no semantic reason.
- `Prime Catcher` and `Hariyama` (legit gust) absent — coverage gap.
- Base Set / Black & White / Cosmic Eclipse cards surfaced through a
  "Standard-only" search — the `regMarkMin` filter leaks `null` marks and does
  not respect reprint legality.

## Decisions (locked)

- **Add `snipe`** as a 17th verb: single-target damage to an opponent's benched
  Pokémon. `spread` stays multi-target; `gust` stays forced-switch; `pivot` stays
  switch-your-own.
- **Definitions as data** — promote the taxonomy table into code as a single
  source of truth, injected into both the classifier and query-parser prompts.
- **Legality-aware Standard filter** — a card name is searchable iff it has an
  H-on printing; return that printing. Reuse the existing `CardRepository` /
  `content-auditor` reprint logic rather than raw `regMark >= "H"`.
- **Tokenization stays `>= 3`** — unify the read-side tokenizer with the
  normalizer's (stop-words + length); no normalizer re-run.
- **Sequence data-first** — classifier + bulk re-classification + eval ship
  before retrieval tuning (retrieval over wrong tags is still wrong).

### On errata (resolved)

Legality-aware means "return the H-on printing of a legal name." That printing
carries the *current* text, so errata (functionally-changed reprint text) is not
a search concern — it only matters for deck-checker rulings over old printings,
which is out of scope here. Recorded in `CONTEXT.md`; revisit only if the search
ever returns old printings by design.

---

## Taxonomy (24 verbs, definitions as data)

The verb list and its canonical definitions move from prose/spec into code.
The verb list + Effect Schemas live in `@pokedojo/types` (the schema's
`S.Literal` depends on them); the per-verb definitions and the pure helpers
that consume them live in `@pokedojo/logic`:

```ts
// packages/types/src/card-function.ts — verb list, sources, schemas

export const CARD_FUNCTION_VERBS = [
  "draw", "tutor", "accel", "recover", "heal", "gust", "pivot",
  "lock", "hand-disrupt", "energy-deny", "mill", "spread", "snipe",
  "boost", "condition", "protect", "ramp",
] as const;
export type CardFunctionVerb = (typeof CARD_FUNCTION_VERBS)[number];

export const FUNCTION_SOURCES = [
  "ability", "attack", "item", "supporter", "stadium", "tool", "pokemon", "energy",
] as const;
export type FunctionSource = (typeof FUNCTION_SOURCES)[number];

/** Canonical semantics for one verb — the single source of truth for prompts + validation. */
export interface CardFunctionDefinition {
  readonly verb: CardFunctionVerb;
  readonly definition: string;      // one or two sentences
  readonly sources: readonly FunctionSource[]; // classifier may NOT emit a source outside this set
  readonly targets?: readonly string[];
  readonly scopes?: readonly string[];
  readonly examples: readonly string[];
}

export const CARD_FUNCTION_DEFINITIONS: readonly CardFunctionDefinition[] = [
  { verb: "draw",  definition: "Draw cards to hand (draw-N, draw-to-size, discard-then-draw).", sources: ["ability", "attack", "supporter"], examples: ["Dudunsparce", "Drakloak", "Bibarel"] },
  { verb: "tutor", definition: "Search the deck for a specific card and put it into hand.", sources: ["ability", "item", "supporter"], examples: ["Meowth ex", "Secret Box", "Earthen Vessel"] },
  { verb: "accel", definition: "Attach extra energy or reduce energy cost, beyond the one-per-turn rule.", sources: ["item", "supporter", "ability"], targets: ["energy"], examples: ["Crispin", "Dark Patch", "Chien-Pao"] },
  { verb: "recover", definition: "Recover resources (Pokémon/energy/trainers) from discard.", sources: ["item", "supporter"], examples: ["Night Stretcher", "Energy Recycler", "Lana's Aid"] },
  { verb: "heal", definition: "Remove damage counters / heal HP.", sources: ["item", "supporter", "ability"], targets: ["damage"], examples: ["Jumbo Ice Cream", "Wally's", "AZ's"] },
  { verb: "gust", definition: "Force an opponent's Pokémon (usually from the bench) into the Active spot. NEVER for effects that merely damage the bench.", sources: ["supporter", "item", "ability", "attack"], targets: ["opponent-pokemon"], scopes: ["bench-to-active"], examples: ["Boss's Orders", "Prime Catcher", "Counter Catcher", "Hariyama"] },
  { verb: "pivot", definition: "Switch or retreat YOUR OWN Active Pokémon to the bench.", sources: ["item", "tool", "ability", "supporter"], targets: ["own-pokemon"], examples: ["Switch", "Air Balloon", "Latias ex", "Rescue Board"] },
  { verb: "lock", definition: "Prevent the opponent from playing items, using abilities, or retreating.", sources: ["attack", "stadium", "ability"], examples: ["Budew", "Watchtower"] },
  { verb: "hand-disrupt", definition: "Disrupt the opponent's hand (shuffle away, discard, force a redraw).", sources: ["supporter", "item"], targets: ["opponent-hand"], examples: ["Iono", "Judge", "Unfair Stamp"] },
  { verb: "energy-deny", definition: "Remove the opponent's energy (discard from Pokémon/field).", sources: ["item", "attack"], targets: ["opponent-energy"], examples: ["Enhanced Hammer", "Crushing Hammer"] },
  { verb: "mill", definition: "Discard cards from the opponent's deck.", sources: ["supporter", "attack"], targets: ["opponent-deck"], examples: ["Xerosic's Machinations"] },
  { verb: "spread", definition: "Place damage counters across MULTIPLE of the opponent's Pokémon.", sources: ["attack", "ability"], targets: ["opponent-pokemon"], scopes: ["counters"], examples: ["Dragapult ex", "Froslass"] },
  { verb: "snipe", definition: "Deal damage to a SINGLE targeted Pokémon on the opponent's bench. NOT gust (no forced switch).", sources: ["attack", "ability"], targets: ["opponent-bench-pokemon"], scopes: ["counters", "damage"], examples: ["Fezandipiti ex", "Dusknoir"] },
  { verb: "boost", definition: "Increase your own Pokémon's damage.", sources: ["tool", "supporter"], targets: ["own-damage"], examples: ["Binding Mochi", "Black Belt's Training"] },
  { verb: "condition", definition: "Inflict a special condition (poison/burn/sleep/confusion/paralysis).", sources: ["attack", "ability"], targets: ["special-condition"], examples: ["Pecharunt ex"] },
  { verb: "protect", definition: "Prevent damage to the bench / reduce damage taken.", sources: ["stadium", "ability"], targets: ["bench", "damage"], examples: ["Battle Cage", "Manaphy"] },
  { verb: "ramp", definition: "Provide energy directly from deck/discard in bulk (energy-provide).", sources: ["ability", "energy"], targets: ["energy-provide"], examples: ["Meganium", "Neo Upper Energy"] },
];
```

Unit test: every verb has exactly one definition; every definition's `verb` is
declared in `CARD_FUNCTION_VERBS`; every `sources` entry is in `FUNCTION_SOURCES`.

---

## Layer 1 — data quality

### 1a. Schema change (`snipe`)

`CardFunctionEntrySchema.function` and `CardFunctionVerb` gain `"snipe"`
(purely additive — old docs decode fine).

### 1b. Prompt injection

`buildSystemPrompt()` in `card-function-classifier-firestore.ts` renders the
definitions table (verb → definition + allowed sources + examples) instead of
the bare list. Same for the query-parser `systemPrompt()` in
`card-function-parser-live.ts`. Both share one `renderTaxonomyPrompt()` helper
in `@pokedojo/logic`.

### 1c. Source validation (secondary guard — not the fix)

`isSourceAllowedForVerb(verb, source)` in `@pokedojo/logic`; `normalizeEntries()`
drops entries whose `source` is outside the verb's allowed set.

> **Honest framing:** this catches *incoherent* combinations (`draw(tool)`,
> `gust(energy)`) but does **not** catch the Fezandipiti case — `gust(attack)` is
> a valid source. The semantic fix is the prompt (1b) + manual seed (1d) + eval
> (1f). `LOW_CONFIDENCE_THRESHOLD` cannot catch confidently-wrong tags (Fezandipiti's
> `gust` carried confidence 0.9–1.0), so it is not the guard here.

### 1d. Manual seed (ground truth, never overwritten)

`MANUAL_FUNCTION_SEED` (docId → entries, `classifiedBy: "manual"`) in
`packages/db/src/seed/card-functions-manual.ts`. The classifier reads cache
first, so `manual` docs are authoritative and never reclassified. Seed the known
set: Boss's Orders, Prime Catcher, Counter Catcher, Hariyama (gust); Switch,
Air Balloon, Latias ex (pivot); Fezandipiti ex, Dusknoir (snipe).

### 1e. Bulk re-classification

`apps/ingest/src/scripts/reclassify-card-functions.ts` (Effect +
`FirestoreClientLive` + `VertexAiLive`) with:

- **Seed first:** upsert `MANUAL_FUNCTION_SEED` docs (`classifiedBy: "manual"`)
  to Firestore before reclassifying, so ground truth is present on read.
- **Batch + resume:** process in chunks; persist a cursor (last processed docId)
  to a Firestore doc so a crash resumes, not restarts.
- **Quota-aware:** bounded concurrency (reuse the classifier's 8), backoff on
  429/503 (Vertex errors already carry `status`).
- **Skip `manual`/`seed`:** never overwrite ground truth.
- **Write-back:** `set` (overwrite) `card_functions` docs for `llm`-classified
  cards only.
- CLI hook: `pnpm ops cards --reclassify-functions [--limit N] [--resume]`.

### 1f. Golden eval set (acceptance gate — new)

`packages/db/src/queries/card-function-eval.ts` + a fixture of ~12
hand-labeled cards (docId → expected verbs). A `pnpm ops cards --eval-functions`
command runs the classifier against the fixture and prints per-card pass/fail.
This is the gate that proves 1b/1c actually moved the needle — reclassification
does not ship without it. Minimum acceptance: Fezandipiti ex → `snipe`+`draw`
(no `gust`); Boss's Orders / Prime Catcher / Hariyama → `gust`; Switch / Air
Balloon → `pivot`; Dragapult ex → `spread` (no `snipe`).

### Layer 1 errors

```ts
export class CardFunctionClassifyError extends Data.TaggedError("CardFunctionClassifyError")<{
  readonly message: string;
  readonly cause?: unknown;
}> {}
export class BulkReclassifyError extends Data.TaggedError("BulkReclassifyError")<{
  readonly message: string;
  readonly cause?: unknown;
}> {}
```

---

## Layer 2 — retrieval

All in `packages/db/src/queries/card-function-search-live.ts` unless noted.

### 2a. `freeTextForVector` empty fallback (defensive fix)

```ts
const rawFree = parsed?.freeTextForVector ?? query.text ?? "";
const freeText = rawFree.trim() === "" ? (query.text ?? "") : rawFree;
```

`??` does not catch `""`, so an empty `freeTextForVector` would silently disable
dense+sparse. The fallback is a correct defensive fix, but it is **not** the
cause of the uniform-tie bug.

> **Verified root cause of the `0.500` tie (2026-08-22):** for
> `"gusting for exempla"` the parser returns `functions=[gust]`, `tilt=sparse`,
> and a non-empty `freeTextForVector`. `weightsForTilt("sparse")` raises sparse to
> `0.3`; with dense unavailable (embedding index) and sparse matching nothing
> (garbled tokens), every card collapses to `(0.3·0 + 0.3·1)/0.6 = 0.5`. The fix
> is the tie-break (2d) plus reclassified tags (Layer 1) plus dense in prod — not
> 2a.

### 2b. Legality-aware Standard filter (replaces raw regMark)

Replace the per-print `regulationMark < regMarkMin` filter with name-based
Standard legality:

- Candidate names whose **any** H-on printing exists are legal (reuse
  `CardRepository.getStandardPrintsByName` / `content-auditor` reprint logic).
- Return the H-on printing (current text), deduped by name (see 2c).

This fixes both the `null`-regMark leak *and* the Base-Set-Switch-style reprint
exclusion. Old printings of a legal name surface **once**, as their legal print.

### 2c. Dedupe printings

Extract `keepLatestPerName` from `scripts/commands/cards.ts:100` into
`@pokedojo/logic` (pure), applied post-ranking so one row per canonical name.
With 2b this becomes "prefer the legal/H-on print."

### 2d. Ranking tie-break (drop the "no-slice" idea)

Keep `findByFunction` bounded. The fix is in the final sort, not candidate
expansion:

```ts
results.sort((a, b) =>
  (b.score - a.score)
  || ((b.dense ?? -1) - (a.dense ?? -1))
  || ((b.sparse ?? -1) - (a.sparse ?? -1))
  || ((b.usage ?? -1) - (a.usage ?? -1))
  || (matchedStrength(b) - matchedStrength(a))   // prefer cards where the matched fn is primary/strong
  || (regRank(b) - regRank(a)),                  // newest regulation mark first
);
```

Dense/sparse/usage alone do NOT break the `0.5` tie (they are `undefined`/`0`
for all cards there), so the final fallbacks are the matched entry's strength +
regulation-mark recency. Identical structured scores fall back to retrieval
strength, never Set-insertion/doc-ID order. Prime Catcher's absence is a
**coverage** (Layer 1) problem, not a slice problem — it is fixed by 1e, not by
expanding `findByFunction`.

### 2e. Tokenization consistency (no migration)

Unify read-side `tokenize` (`packages/logic/src/card-function/sparse.ts`) with
the normalizer's (`pass-normalize.ts:271`): same stop-word set, same `>= 3`
min-length. One shared `tokenize` helper in `@pokedojo/logic`. No `searchTokens`
re-run — the stored tokens already satisfy `>= 3`; only the query side was out of
sync.

### 2f. Parser resilience

Wrap `parser.parse` in `Effect.either` (like dense); on `Left`, fall back to
`{ functions: [], attributes: {}, freeTextForVector: query.text }` so an LLM
hiccup degrades to sparse+dense rather than failing the whole search.

### 2g. Query observability (new — enables 2a verification)

Log (behind `Effect.logDebug` / a span attribute) the parsed
`{ functions, attributes, freeTextForVector, tilt }` and per-modality presence
for each query. This is how we confirm 2a's hypothesis before/after the fix, and
it makes future "why does this query return X" diagnoses cheap.

---

## Service interfaces (Effect)

```ts
// @pokedojo/CardFunctionClassifier — add force-reclassify
interface CardFunctionClassifier {
  classify(cardId: string): Effect.Effect<readonly CardFunctionEntry[], CardFunctionClassifierError>;
  classifyMany(cardIds: readonly string[]): Effect.Effect<ReadonlyMap<string, readonly CardFunctionEntry[]>, never>;
  /** Reclassify a card even when cached (bulk reclassification). */
  reclassify(cardId: string): Effect.Effect<readonly CardFunctionEntry[], CardFunctionClassifierError>;
}
```

`reclassify` skips the cache read but still writes back; it refuses to overwrite
`classifiedBy === "manual" | "seed"` docs (returns cached entries unchanged).

---

## File locations

| Change | File |
|---|---|
| 24-verb list + schemas | `packages/types/src/card-function.ts` |
| definitions + validation + prompt renderer | `packages/logic/src/card-function/taxonomy.ts` |
| schema exports | `packages/types/src/index.ts` |
| classifier prompt + validation + `reclassify` | `packages/db/src/queries/card-function-classifier-firestore.ts` |
| parser prompt | `packages/db/src/queries/card-function-parser-live.ts` |
| manual seed | `packages/db/src/seed/card-functions-manual.ts` |
| golden eval fixture + runner | `packages/db/src/queries/card-function-eval.ts` |
| retrieval fixes (2a–2g) | `packages/db/src/queries/card-function-search-live.ts` |
| legality-aware filter (reuse `CardRepository`) | `packages/db/src/queries/card-function-search-live.ts` + `packages/logic/src/legality/` |
| shared tokenize + `keepLatestPerName` | `packages/logic/src/card-function/` |
| bulk reclassification (batched, resumable) | `apps/ingest/src/scripts/reclassify-card-functions.ts` |
| CLI hooks | `scripts/commands/cards.ts` |

## Out of scope

- Deck recommendation engine.
- Web review surface (CLI `--review-functions` / `--eval-functions` stays the loop).
- Re-embedding (corrected tags don't touch embedding vectors).
- Errata-aware legality (deferred — search returns H-on prints with current text).
- `card_roles` / `CardClassifier` (legacy 7-axis) — untouched; migration is a
  separate decision.

## Open questions (minor)

- One-off vs scheduled re-classification (start one-off; scheduled on set release
  later).
- Whether `--eval-functions` becomes part of CI or stays a manual pre-release gate.
