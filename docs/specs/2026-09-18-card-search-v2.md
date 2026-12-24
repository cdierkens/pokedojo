# Card Search v2 — Format-aware, faceted, self-refreshing

**Status:** Approved design (brainstorm 2026-09-18)
**Supersedes in part:** `2026-08-18-card-function-search.md`, `2026-08-22-card-function-search-repair.md`
**Sequencing:** Approach A — three stacked PRs (data plane → engine contract → UI)

## Problem

1. **Freshness is manual and expensive.** New sets land in `cards` via ingest but are
   invisible to search until someone runs `pnpm ops cards --reclassify-functions`
   (re-bills Gemini for the whole ~3k Standard pool) *and*
   `apps/ingest/src/scripts/embed-cards.ts` (full re-embed). Pitch Black (me05, 120
   cards) has been in Firestore since July with zero classifications.
2. **Legality is hardcoded** as `regulationMark >= "H"` in four places
   (`card-function-reclassify-firestore.ts:24`, `embed-cards.ts:17`,
   `CardRepository` legal-name set, `card-function-search-live.ts:183-186`).
   Supporting Expanded/GLC means touching all four.
3. **Two competing taxonomies.** `card_functions` (24 verbs, ~3k docs, powers search)
   and `card_roles` (7 axes, **83 docs**, powers Deck Audit + kata extractor).
   Deck Audit is blind to ~97% of Standard.
4. **Search has one text box** and no way to narrow results. The engine already
   computes facets and matched functions; the UI discards them.

## Non-goals

- Populating Expanded or GLC pools (design for it; don't build it).
- Client-side index / type-ahead (measured at 59 KB Standard / 410 KB all,
  gzipped — viable, but deferred until a deck-builder use case needs it).
  The 2026-12-23 Workshop deck builder is that first builder caller; it reuses the
  server-side search services (no client index) — see
  `docs/specs/2026-12-23-deck-builder.md`.
- Filter-relative ranking (ranking is over the format pool; facets narrow it).
- Overriding tcgdex regulation marks. Cards with `regulationMark: null` are not
  Standard-legal until the source says otherwise (30th Celebration until ~Sep 25;
  30th Classic Collection never).

## Decisions

| # | Decision | Rationale |
|---|---|---|
| D1 | Incremental transformer classifies + embeds cards that are **legal-in-format and missing** a classification/embedding | Zero-touch releases; selector on *current* mark so late-marked sets auto-enter |
| D2 | Trust tcgdex marks; no override table | Source is correct for the cases we checked; avoid inventing legality |
| D3 | `card_roles` **derived** from `card_functions` via a **partial** verb→axis map in `packages/logic`; `scripts/classify-cards.ts` retired | One LLM source of truth; Deck Audit coverage 83 → ~3k. Orphan verbs map to nothing — axis membership is evidence-backed, never forced |
| D4 | **Format** is a top-level dimension; `isLegal(card, format)` replaces every hardcoded `"H"` | Expanded/GLC become "populate the pool", not "rewrite search" |
| D5 | Filters server-side. Text parsed **once** per text change; parsed facets materialized into explicit state. Within-facet **OR**, across-facet **AND**. Every active facet rendered as a removable chip regardless of origin | LLM parse becomes visible and correctable with one click; matches PTCGL/Limitless filter semantics |
| D6 | Auto-classified entries ship immediately; entries under a confidence threshold are flagged and counted in ops status | Keeps The Oracle autonomous; gives a review queue instead of a gate |
| D7 | `card_functions` docs for rotated-out cards are **kept** | They are Expanded's classifications; the selector is "legal in format", not "exists" |

---

## PR 1 — Data plane

### 1.1 Format & legality (`packages/logic`)

```ts
// packages/logic/src/format/format.ts
export const FORMATS = ["standard", "expanded", "glc"] as const;
export type Format = (typeof FORMATS)[number];

export interface FormatRules {
  readonly format: Format;
  /** Inclusive lowest legal regulation mark; null = no mark requirement. */
  readonly regMarkMin: null | string;
  /** Card names banned in this format (GLC). Empty for Standard. */
  readonly bannedNames: ReadonlySet<string>;
}

export const FORMAT_RULES: Readonly<Record<Format, FormatRules>>;

/** Card-level legality only. Deck-level rules (singleton, one type) are not here. */
export function isLegalPrinting(card: LegalityCardInput, format: Format): boolean;

/** Name-based legality: any legal printing of the name makes all printings legal. */
export function legalNamesFor(cards: readonly LegalityCardInput[], format: Format): ReadonlySet<string>;

export interface LegalityCardInput {
  readonly name: string;
  readonly regulationMark: null | string;
}
```

- `isLegalPrinting` returns `false` when `regulationMark` is `null` and
  `regMarkMin` is non-null (D2).
- Only `standard` has a populated pool in this spec; `expanded`/`glc` rules are
  declared so call sites compile against the abstraction, and any request for an
  unpopulated format fails with `FormatNotPopulatedError` (see 1.4).

### 1.2 Replace hardcoded `"H"` sites

| Site | Change |
|---|---|
| `card-function-reclassify-firestore.ts:24` | `listStandardCardIds()` → `listLegalCardIds(format)` using `FORMAT_RULES[format].regMarkMin` |
| `embed-cards.ts:17` | Script deleted; superseded by transformer (1.3) |
| `CardRepository` legal names | `legalNames(format)` delegating to `legalNamesFor` |
| `card-function-search-live.ts:183-186` | Reads `query.format` (default `"standard"`), uses `legalNames(format)` + `isLegalPrinting` |

### 1.3 Incremental transformer `card-function-indexer` (`apps/ingest/src/transform/`)

Registered in `pipeline-registry.ts`, ordered **after** `card-normalizer`.

```ts
interface CardFunctionIndexerDeps {
  readonly cards: CardRepository;                 // read pool
  readonly functions: CardFunctionQueries;        // has(docId)
  readonly classifier: CardFunctionClassifier;    // Gemini
  readonly embeddings: EmbeddingStore;            // per-format blob (1.5)
  readonly clock: Clock.Clock;
}

type IndexerError =
  | CardFunctionClassifierError
  | EmbeddingStoreError
  | FirestoreInfraError
  | FormatNotPopulatedError;

interface IndexerReport {
  readonly format: Format;
  readonly classified: number;
  readonly embedded: number;
  readonly failed: readonly string[];      // docIds; run continues
  readonly lowConfidence: number;          // D6
}

runCardFunctionIndexer(format: Format, opts?: { limit?: number }):
  Effect.Effect<IndexerReport, IndexerError, CardFunctionIndexerDeps>
```

Algorithm per format (Standard only in v1):
1. `pool = cards where isLegalPrinting(card, format)`
2. `toClassify = pool − { id | functions.has(id) }` (manual/seed docs count as present)
3. `toEmbed = pool − embeddings.ids(format)`
4. Classify with concurrency 8, `Effect.either` per card, collect failures.
5. Embed `toEmbed` in batches of 128 → `embeddings.append(format, vectors)`.
6. Write `IndexerReport` to the ingest run metadata; emit
   `lowConfidence` for ops status.

Idempotent: re-running with nothing missing is a no-op (0 LLM calls).
Cursor/resume state (`reclassify_state/card-functions`) is removed — gap detection
replaces it. `--reclassify-functions` on the CLI remains as an explicit *force*
path (overwrite llm tags) and gains `--format`.

### 1.4 Errors

```ts
class FormatNotPopulatedError extends Data.TaggedError("FormatNotPopulatedError")<{ format: Format }> {}
```

### 1.5 Embedding store — per-format, append-only

`EmbeddingIndex` (`packages/db/src/embeddings/embedding-index.ts`) gains a write
side and a format key:

```ts
interface EmbeddingStore {
  readonly ids: (format: Format) => Effect.Effect<ReadonlySet<string>, EmbeddingStoreError>;
  readonly append: (format: Format, rows: readonly { id: string; vector: readonly number[] }[])
    => Effect.Effect<void, EmbeddingStoreError>;
}
```

Blob path: `card-embeddings/{format}.json`. `standard.json` is migrated as-is.
Append = read → merge → write (blob is ~3k×768 floats; fine). Read-side cache is
invalidated on append within the same process.

### 1.6 Roles derived from functions (`packages/logic`)

```ts
// packages/logic/src/card-roles/derive.ts
export const ROLE_AXES = [
  "draw-search", "consistency-setup", "energy-accel", "gust-targeting",
  "disruption-control", "recovery-tech", "switching-mobility",
] as const;
export type RoleAxis = (typeof ROLE_AXES)[number];

/** Partial by design — verbs absent here contribute to no axis (D3). */
export const VERB_TO_AXIS: Readonly<Partial<Record<CardFunctionVerb, RoleAxis>>>;

export interface RoleEntry { readonly axis: RoleAxis; readonly strength: number }

/** strength = max entry.strength among verbs mapped to that axis; entries with confidence < threshold ignored. */
export function deriveRoles(entries: readonly CardFunctionEntry[], opts?: { minConfidence?: number }): readonly RoleEntry[];
```

Initial mapping (each row is a claim to be verified against real cards during
implementation; unmapped verbs are listed explicitly so the gap is visible):

| Axis | Verbs |
|---|---|
| draw-search | draw, tutor, deck-stack |
| energy-accel | accel, energy-transfer, ramp |
| gust-targeting | gust |
| disruption-control | lock, hand-disrupt, energy-deny, mill |
| recovery-tech | recover, heal, cleanse |
| switching-mobility | pivot, bounce |
| consistency-setup | *(none yet — needs evidence)* |
| **unmapped** | snipe, spread, boost, copy, condition, protect, prize, self-mill |

Consumers: `toolbelt.deck-audit.tsx` and `packages/logic/src/kata-audit/extractor.ts`
call `deriveRoles(functions)` instead of reading `card_roles`. `card_roles`
collection and `scripts/classify-cards.ts` are deleted. `CardClassifier` service
is removed from `reading-data.md`.

### 1.7 Ops status

`pnpm ops status` gains a line per populated format:
`functions: 3025/3025 classified · 3025 embedded · 14 low-confidence (< 0.6)`.
Counts come from the last `IndexerReport`; a nonzero "missing" after a completed
run is a warning.

---

## PR 2 — Engine contract

### 2.1 Facet spec (`packages/logic/src/card-function/types.ts`)

Replaces the flat `CardFunctionQueryAttributes` with a multi-valued, OR-within/AND-across spec:

```ts
export interface FacetSpec {
  readonly category?: ReadonlySet<"pokemon" | "trainer" | "energy">;
  readonly trainerType?: ReadonlySet<"item" | "supporter" | "stadium" | "tool">;
  readonly energyType?: ReadonlySet<"basic" | "special">;
  readonly mechanic?: ReadonlySet<string>;          // ex, Mega, Tera, ACE SPEC … (from card.suffix/subtypes)
  readonly type?: ReadonlySet<EnergyType>;
  readonly stage?: ReadonlySet<"basic" | "stage1" | "stage2">;
  readonly weakness?: ReadonlySet<EnergyType>;
  readonly resistance?: ReadonlySet<EnergyType>;
  readonly hp?: NumericRange;
  readonly retreat?: NumericRange;
  readonly attackCostCount?: NumericRange;
  readonly hasAbility?: boolean;
  readonly setId?: ReadonlySet<string>;
  readonly rarity?: ReadonlySet<string>;
  readonly functions?: ReadonlySet<CardFunctionVerb>;
}
export interface NumericRange { readonly min?: number; readonly max?: number }

export interface CardFunctionQuery {
  readonly format: Format;                 // required
  readonly text?: string;
  readonly facets?: FacetSpec;
  /** When true, `text` is used only for dense/sparse retrieval; parser facets are ignored (D5). */
  readonly facetsMaterialized?: boolean;
  readonly usageArchetype?: string;
  readonly limit?: number;
}

export interface CardFunctionSearchResponse {
  readonly results: readonly CardFunctionResult[];
  /** Facets the parser extracted from `text` this request (empty when facetsMaterialized). */
  readonly parsedFacets: FacetSpec;
  readonly totalMatching: number;          // pool size after facets, before limit
}
```

`matchesFacets(card, spec): boolean` is a pure function in `packages/logic`
(unit-tested per facet). `dexId`/`evolveFrom`/`regMarkMin/Max` move into
`FacetSpec` or are dropped if unused (verify at implementation).

### 2.2 Service

```ts
export interface CardFunctionSearch {
  readonly search: (q: CardFunctionQuery)
    => Effect.Effect<CardFunctionSearchResponse, CardFunctionSearchError | FormatNotPopulatedError>;
}
```

### 2.3 Live algorithm changes

1. Parse `text` **only if** `facetsMaterialized !== true`. Merge:
   `effective = unionPerFacet(parsedFacets, q.facets)` (D5).
2. Pool = `legalNames(format)` ∩ `isLegalPrinting(·, format)`.
3. Retrieval (dense/sparse/structured) as today, but structured retrieval uses
   `effective.functions`; **`MAX_CANDIDATES` removed** — score all pool cards that
   pass `matchesFacets` (pool ≤ ~3k, in-memory).
4. Facet-only query (no text): skip parser and dense/sparse; rank by play rate,
   then reg mark, then name.
5. Dedup to newest printing per name; `totalMatching` counted after dedup, before limit.

### 2.4 Web loader contract (`toolbelt.card-search.tsx`)

URL state is the source of truth: `?q=…&format=standard&type=Fire,Water&fn=draw&hp=120-&m=1`
where `m=1` means "facets materialized". Loader flow:

- `m` absent and `q` present → call with `facetsMaterialized: false`; on response,
  **redirect** to the same URL with `parsedFacets` merged into params and `m=1`.
- Otherwise call with `facetsMaterialized: true`.

This makes the "parse once" rule a property of the URL, so back/forward, sharing,
and reload all behave.

### 2.5 Amendments from the PR-2 audit (2026-09-19)

Resolved after PR 1 shipped and the live data / engine were inspected. These
override §2.1–2.4 where they conflict.

| # | Decision | Evidence / rationale |
|---|---|---|
| D8 | **Pool-first only when facets are active.** If `effective` has any facet, enumerate the cached legal pool, `matchesFacets`, then score; dense/sparse scores come from the existing top-200 lists (undefined otherwise → rank by structured + play rate). Unfiltered text queries keep retrieve-then-filter and `MAX_CANDIDATES`. | Fixes the real defect (text + filter under-fills `limit`) without re-tuning fusion for every query. §2.3.3 "remove `MAX_CANDIDATES`" is withdrawn. |
| D9 | `functions` facet keeps **verb × optional target**: `ReadonlySet<FunctionSelector>` where `FunctionSelector = { function: CardFunctionVerb; target?: string }`; equality on both fields; a selector without target matches any target. Serialized in URLs as `fn=lock:item,draw`. | Targets are a bounded per-verb taxonomy (`taxonomy.ts`), the parser emits them today ("item lock" vs "retreat lock"), and the live `entryMatches` already honors them. Flattening to verbs would regress search. |
| D10 | `mechanic` derives from `card.suffix` only, lower-cased; `EX`→`ex`. Today the only value is `ex` (535 cards). `subtypes` is `null` on all 3,025 legal cards and is ignored. | Data inspection. The spec's "Mega, Tera, ACE SPEC" list has no source field yet; facet stays `ReadonlySet<string>` so new suffixes appear without a code change. |
| D11 | `energyType` facet values are `"basic" \| "special"`, mapped from tcgdex `Normal`/`Special` in `matchesFacets`. `stage`/`category`/`trainerType` compare case-insensitively against stored `Basic`/`Stage1`/`Pokemon`/`Supporter`. | Stored casing differs from spec literals; normalize at match time like `matchesAttributes` does now. |
| D12 | `dexId`, `evolveFrom`, `regMarkMin`, `regMarkMax` are **dropped** from the query; `format` replaces the reg-mark pair. Pool = `legalNamesFor(cards, format)` ∩ `isLegalPrinting`. | Zero callers (web route and `ops cards` pass `text` only). This is the last inline `"H"` site. |
| D13 | Parser failure with `facetsMaterialized: false` degrades to `parsedFacets: {}` and dense/sparse over raw `text` (as today); it is **not** an error. `FormatNotPopulatedError` and `CardFunctionSearchError` are the only failures. | Keeps search available when Gemini is down; the loader still redirects to `m=1` so the failure is not retried on every reload. |

Callers to update in PR 2: `apps/web/app/routes/toolbelt.card-search.tsx` (loader
contract §2.4; UI unchanged until PR 3), `scripts/commands/cards.ts` (`--format`
already exists on the command; pass it).

---

## PR 3 — UI

Primitives to add to `packages/ui` first (per `ui-engineering`): `Dialog`
(modal sheet), `ToggleChipGroup` (multi-select icon/label chips, OR semantics),
`RangeInput` (comparator `Select` + numeric `Input`), `FilterChip` (active facet
with remove ×), `ResultCount`.

Route composition:
- Text `Input` + **Filters** `Button` (badge with active count) + `format` `Select` (Standard only, disabled options for others).
- Active facet chips row under the input — one chip per selected value, all removable, no visual distinction by origin (D5).
- Filter `Dialog` sections mirror `FacetSpec`: Card Type · Mechanic · Type · Stage · HP · Attack cost · Retreat · Has (Ability, Weakness, Resistance) · Weakness · Resistance · Set · Rarity · **Function**. Footer: `See N cards` (`isLoading` while the debounced count request is pending) · Cancel · Clear.
- Results: existing `CardFace` list; each result shows matched-function badges (already available) and play rate.
- States: `Skeleton` while loading, `EmptyState` on zero results with "Clear filters" action, `Callout` on error.

v1 facet cut (proposed — trim freely): Card Type, Mechanic, Type, Stage, HP,
Weakness, Resistance, Has Ability, Set, Function. Defer Attack cost, Retreat,
Rarity, Artist.

**As shipped (PR 3 amendments):**
- Dialog sections: Card Type · Trainer Type · Type · Stage · Mechanic · Has Ability · HP · Weakness · Resistance · Function (verbs; targets only via parser). Set deferred with the rest — every facet still renders/removes as a chip when present in the URL.
- `RangeInput` is a min/max pair (not comparator + number); it maps 1:1 onto `NumericRange` and the `hp=60-120` URL form.
- New text re-parses: the search `Form` carries facets as hidden inputs and omits `m`, so typed text is parsed and unioned with the current facets (D5). Chip removal / dialog Apply / format change navigate with `m=1`.
- Live count: the dialog reloads the route loader with `count=1` (`limit: 0`, no redirect) via `useFetcher`, debounced 300 ms.
- Error `Callout`: 422/500 surface through the existing `RouteErrorBoundary`; no route-local callout.
- E2E for the modal flow is deferred — the route is behind the `card-search` flag, which the E2E harness does not enable. Verified manually via Playwright against the dev server.
- Materialized URLs carry parser ranking state as `t=<tilt>` (`dense`/`sparse`/`structured`; absent or invalid means `none`). When the parser strips vector text to a non-empty value distinct from `q`, the loader also carries it as `v=<freeTextForVector>` so the second `m=1` request embeds the same text as the first parse.

---

## Testing

- `isLegalPrinting`/`legalNamesFor`: null mark, below/at/above min, banned name.
- `deriveRoles`: mapped verb, unmapped verb → no axis, max-strength aggregation, confidence threshold.
- `matchesFacets`: one test per facet key; OR within, AND across; empty spec matches all.
- Indexer: no-op when nothing missing (0 classifier calls); classifies only the gap; failures collected not thrown; `lowConfidence` counted.
- Search live: `facetsMaterialized` skips parser; union merge; facet-only ranking; `totalMatching`.
- Loader: redirect-on-first-parse; `m=1` round trip stable.
- E2E: open modal → toggle Fire + Water → count updates → apply → chips render → remove chip → results widen.

## Migration / cleanup

- Delete `scripts/classify-cards.ts`, `card_roles` writer, `apps/ingest/src/scripts/embed-cards.ts`, `reclassify_state/card-functions`.
- Update `agent-patterns/reading-data.md` (remove `CardClassifier`; add `Format`, indexer), `docs/agents/domain-grounding.md` (Standard = H-on via `FORMAT_RULES`), `CONTEXT.md` (done: Format, Card role, mark table).
- ADR: none warranted — decisions are reversible and documented here.

## Open items for planning (not design)

- Confidence threshold for D6 (start 0.6; tune from review queue).
- ~~Whether `mechanic` derives from `suffix`, `subtypes`, or both~~ — resolved: D10.
- Cloud Run memory headroom when the transformer appends to the embedding blob.
