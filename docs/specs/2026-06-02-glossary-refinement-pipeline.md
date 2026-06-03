# Iterative Glossary Refinement Pipeline

**Status:** Draft  
**Date:** 2026-06-02  
**Depends on:** Ingest Pipeline Architecture, Context Grounding (2026-05-29)

## Problem

The glossary exists in three disconnected representations:

1. **`tcg-glossary.ts`** — ~30 hand-curated entries for LLM context grounding (hardcoded)
2. **`glossary-extract.ts`** → `glossary-generate.ts` — automated frequency extraction from justinbasil.com, produces skeleton MDX with "Definition pending"
3. **`app/content/glossary/*.mdx`** — hand-written rich content with `<LogicNode>` components

These don't talk to each other. Generated terms never get promoted. New terms surfaced by transcripts, articles, tweets, and reddit posts are never captured. The hardcoded glossary can't grow without developer intervention.

Meanwhile, the platform already ingests **7 sources** (`limitless`, `pokebeach`, `pokemon-com`, `reddit`, `tcgdex`, `twitter`, `youtube`) across **10 content types** — a rich corpus that goes untapped for glossary construction.

## Solution

Build a **glossary-refiner** transform pipeline that treats `raw_items` as its evidence corpus. Using iterative multi-pass refinement (a standard NLP pattern for corpus-driven knowledge base construction), it extracts, defines, validates, and promotes glossary terms over time — strengthening accuracy with each new batch of ingested content.

The UI transitions from reading static MDX files to querying a live Firestore `glossary` collection that the pipeline continuously enriches.

## Architecture

### Pipeline Registration

```
Pipeline: glossary-refiner
Trigger: Opportunistic — runs after each ingest batch
Input:   BigQuery raw_items (all sources, all content types)
Output:  Firestore glossary collection
```

Registered in `apps/ingest/src/pipeline/registry.ts` alongside `decision-trainer`.

### Data Flow

```
raw_items (BQ)
    ↓ [all content types: articles, transcripts, tweets, posts, meta_snapshots...]
Pass 1: EXTRACT — source-aware term extraction
    ↓ outputs: candidate terms with frequency + usage contexts
Pass 2: DEFINE — LLM-assisted definition generation (Gemini + TCG context)
    ↓ outputs: draft definitions for high-frequency candidates
Pass 3: VALIDATE — cross-reference against corpus + source tiers
    ↓ outputs: confidence scores, promotion decisions
Sink: Firestore glossary collection
    ↓ [terms that fail validation]
Review Queue (Firestore subcollection or status field)
```

### Source Authority Tiers

| Tier | Sources | Role | Promotion Power |
|------|---------|------|-----------------|
| **Official** | `pokemon-com` | Rules language, canonical definitions | Instant → `verified` |
| **Community** | `pokebeach`, `limitless`, `justinbasil` | Competitive analysis, deck archetypes | 3+ agreement → `verified` |
| **Usage** | `youtube`, `twitter`, `reddit` | Frequency signal, slang, aliases | Discovery + validation evidence |

### Content Type Dispatch (Pass 1)

Each content type contributes different signal:

| Content Type | Extraction Strategy | Signal Type |
|-------------|-------------------|-------------|
| `article` | Structured NLP: headings = terms, paragraphs = definitions | Definitions, relationships |
| `vod_transcript` | Frequency counting, n-gram extraction | Usage frequency, aliases |
| `tweet` | Short-text entity extraction, hashtag mining | Emerging slang, card-verbs |
| `post` (reddit) | Discussion context, question patterns | Community understanding |
| `meta_snapshot` | Deck archetype names, matchup terminology | Format-specific terms |
| `deck_list` | Card name → verb associations | Card-verb mappings |
| `card` | Official card text keywords | Mechanic terms |
| `tournament_result` | Archetype naming conventions | Format meta-terms |

## Unified Schema

### Firestore Document: `glossary/{termId}`

```typescript
export const GlossaryTermSchema = S.Struct({
  id: S.String,                          // kebab-case slug
  name: S.String,                        // Display name
  definition: S.String,                  // Plain markdown (teaching content lives in MDX overlay)
  categories: S.Array(                   // Term can be multiple things
    S.Literal("mechanic", "card-verb", "format", "slang")
  ),
  aliases: S.Array(S.String),
  related: S.Array(S.String),            // IDs of related terms

  // --- Lifecycle (human-canonical) ---
  confidence: S.Literal("extracted", "draft", "verified", "curated"),
  definedBy: S.optional(S.Literal("official", "community", "llm", "human")),
  createdAt: S.String,

  // --- Pipeline-writable (automated) ---
  frequency: S.Number,                   // Total mentions across corpus
  weight: S.Number,                      // 0-1 normalized relevance
  lastRefinedAt: S.String,               // ISO timestamp
  sourceRefs: S.Array(S.Struct({
    source: SourceLiteral,               // Which ingest source
    contentType: ContentTypeLiteral,     // What kind of content
    retrievedAt: S.String,
    url: S.optional(S.String),
    excerpt: S.optional(S.String),       // Usage context snippet
  })),
  usageContexts: S.Array(S.String),      // Sample sentences showing the term in use
  suggestedAliases: S.optional(S.Array(S.String)),  // Pipeline suggestions, pending review

  // --- Content routing ---
  contentMode: S.Literal("plain", "mdxOverlay"),
  discipline: S.optional(                // Teaching axis (for curated terms with rich content)
    S.Literal("Game State", "Strategy", "Advanced Logic", "Resource Management")
  ),

  // --- Review ---
  reviewStatus: S.optional(S.Literal("pending", "approved", "rejected")),
});
```

### Promotion Rules

```
IF sourceRef includes pokemon-com with definition match:
  → confidence = "verified", definedBy = "official"

IF 3+ distinct community sources agree on definition:
  → confidence = "verified", definedBy = "community"

IF frequency > threshold AND only usage-tier sources:
  → confidence = "draft" (LLM generates definition)
  → flag for review if ambiguous

IF human edits definition:
  → confidence = "curated", definedBy = "human"
  → never overwritten by pipeline (human takes precedence)
```

### Protection: Human-Curated Terms

Terms with `confidence: "curated"` or `definedBy: "human"` are **never overwritten** by the pipeline. The pipeline may:
- Update `frequency` and `weight`
- Append new `sourceRefs` and `usageContexts`
- Suggest new `aliases` (added to review queue, not auto-applied)

## Phase 1: Schema & Firestore Collection

### Tasks

1. **Extend `packages/types`** — Add unified `GlossaryTermSchema` (above) replacing both `GlossaryTerm` and `GlossaryConcept`
2. **Add `packages/db/src/queries/glossary.ts`** — Effect service interface (`GlossaryQueries` tag)
3. **Add `packages/db/src/queries/glossary-firestore.ts`** — Live Firestore implementation (same pattern as `ScenarioQueries`)
4. **Seed script** — Migrate existing data:
   - `tcg-glossary.ts` entries → `confidence: "curated"`, `definedBy: "human"`
   - Hand-written MDX → `confidence: "curated"`, `definedBy: "human"`
   - Generated MDX → `confidence: "extracted"`, `definedBy: "llm"`
5. **Deprecate** `packages/types/src/glossary.ts` (old `GlossaryTerm` schema)

### Service Interface

```typescript
export interface GlossaryQueries {
  readonly list: (opts: {
    minConfidence?: GlossaryConfidence;
    category?: string;
    limit?: number;
  }) => Effect.Effect<GlossaryDoc[], GlossaryQueryError>;

  readonly search: (query: string, opts?: {
    minConfidence?: GlossaryConfidence;
  }) => Effect.Effect<GlossaryDoc[], GlossaryQueryError>;

  readonly getById: (id: string) => Effect.Effect<GlossaryDoc, GlossaryNotFoundError | GlossaryQueryError>;

  readonly upsert: (term: GlossaryDoc) => Effect.Effect<void, GlossaryWriteError>;

  readonly batchUpsert: (terms: GlossaryDoc[]) => Effect.Effect<number, GlossaryWriteError>;
}
```

## Phase 2: `glossary-refiner` Pipeline

### Tasks

1. **Register pipeline** in `apps/ingest/src/pipeline/registry.ts`
2. **Pass 1: Extract** (`pass-extract-terms.ts`)
   - Reads `raw_items` since last run (tracked by pipeline intermediates)
   - Dispatches by `content_type` to source-aware extractors
   - Outputs candidate terms with frequency counts + usage excerpts
3. **Pass 2: Define** (`pass-define-terms.ts`)
   - Filters candidates: frequency > threshold AND no existing definition
   - Uses Gemini with TCG context cache to generate draft definitions
   - Stores as `confidence: "draft"`, `definedBy: "llm"`
4. **Pass 3: Validate** (`pass-validate-terms.ts`)
   - Cross-references draft definitions against usage contexts
   - Checks source tier agreement
   - Promotes or flags for review
5. **Sink** — Writes to Firestore `glossary` collection via `GlossaryQueries.batchUpsert`

### Source-Aware Extractors

```typescript
interface TermExtractor {
  readonly extract: (content: string, metadata: Record<string, unknown>) =>
    Effect.Effect<CandidateTerm[], TermExtractionError>;
}

// Registry maps content_type → extractor
const extractors: Record<string, TermExtractor> = {
  article: articleExtractor,       // heading/definition pattern matching
  vod_transcript: transcriptExtractor,  // frequency + n-gram
  tweet: tweetExtractor,           // entity extraction, hashtags
  post: postExtractor,             // discussion patterns
  meta_snapshot: metaExtractor,    // archetype naming
  // ...
};
```

### Frequency Threshold

- `extracted` → `draft`: requires frequency ≥ 5 across ≥ 2 distinct sources
- `draft` → `verified`: requires source-tier agreement (see Promotion Rules)
- Below threshold: stays `extracted`, accumulates evidence over time

## Phase 3: UI Migration

### Tasks

1. **Update `glossary.tsx` loader** — Replace `fs.readFileSync` with `GlossaryQueries.list()` / `GlossaryQueries.search()`
2. **Filter by confidence** — Only show `verified` + `curated` to end users
3. **Add lifecycle badge** — Visual indicator of term maturity
4. **Add source provenance** — "Defined by pokemon.com • Referenced in 14 transcripts"
5. **Add frequency indicator** — Show community usage weight
6. **Remove `app/content/glossary-generated/`** — No longer needed (Firestore is source of truth)
7. **Keep `app/content/glossary/`** — As escape hatch for rich MDX content (LogicNode, etc.) that can't be expressed in Firestore. Merge at render time if needed.

### Loader Change

```typescript
// Before: reads from filesystem
const handCrafted = readConceptsFromDir(glossaryDir);
const generated = readConceptsFromDir(generatedDir);

// After: reads from Firestore via Effect service
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);
  const query = url.searchParams.get("q") || "";

  const program = Effect.gen(function* () {
    const glossary = yield* GlossaryQueries;
    if (query) {
      return yield* glossary.search(query, { minConfidence: "verified" });
    }
    return yield* glossary.list({ minConfidence: "verified" });
  });

  const concepts = await Effect.runPromise(
    program.pipe(Effect.provide(GlossaryQueriesLive))
  );

  return { concepts, query };
};
```

### UI Enhancements

- **Confidence badge:** Small pill showing "Verified" / "Curated" (draft/extracted hidden)
- **Source provenance:** Below definition — "Sources: pokemon.com (official), 3 PokeBeach articles, 14 VOD transcripts"
- **Frequency bar:** Visual indicator of how often the term appears in community content
- **"Suggest correction" link:** Feeds back to review queue

## Phase 4: Feedback Loop

### The Virtuous Cycle

```
Ingest Pipeline (all 7 sources)
    → raw_items (BQ)
        → glossary-refiner pipeline
            → Firestore glossary collection
                → Vertex AI context cache (context-grounding)
                    → Better LLM extraction (decision-trainer)
                        → Richer transcripts/scenarios
                            → More evidence for glossary terms
                                → (cycle repeats)
```

### Integration Points

1. **Context Grounding** (`apps/ingest/src/context/`) — Replace hardcoded `tcg-glossary.ts` with Firestore query for `confidence >= "verified"` terms
2. **Decision Trainer** — Better glossary in context → fewer hallucinated terms → cleaner extraction → more evidence
3. **Web UI** — Live, growing glossary that reflects the actual competitive TCG landscape

### Deprecation Path

Once Phase 4 is complete:
- `apps/ingest/src/context/tcg-glossary.ts` → replaced by Firestore query
- `apps/web/app/content/glossary-generated/` → deleted
- `apps/ingest/src/glossary-extract.ts` → replaced by `glossary-refiner` pipeline
- `apps/ingest/src/glossary-generate.ts` → replaced by `glossary-refiner` pipeline
- `packages/types/src/glossary.ts` (old GlossaryTerm) → replaced by unified schema

## Resolved Design Decisions

### Rich Content: Firestore + MDX Overlay (Strict Field Ownership)

Firestore owns all metadata + plain definitions. MDX files are body-only overlays for
the ~30 terms that need rich teaching content (`<LogicNode>`, Dojo Disciplines, etc.).

**Field ownership:**
- **Pipeline-writable:** `frequency`, `weight`, `sourceRefs`, `suggestedAliases`, `lastRefinedAt`
- **Human-canonical:** `name`, `definition`, `aliases`, `categories`, `related`, `confidence`, `definedBy`
- **Content routing:** `contentMode: "plain" | "mdxOverlay"` — tells the loader whether to check for an MDX overlay file

Pipeline code only writes to its partition. Human-curated fields are never overwritten.
A build-time validation check ensures every `mdxOverlay` entry has a matching MDX file
and vice versa.

Future: a `"blocks"` content mode can be added when admin-editable structured content
or pipeline-generated teaching material is needed. Not built now.

### Categories: Array (Terms Can Be Multiple Things)

A term can belong to multiple categories simultaneously. "Gusting" is both a `mechanic`
and `slang`. The pipeline appends categories as evidence supports them.

```typescript
categories: S.Array(S.Literal("mechanic", "card-verb", "format", "slang"))
```

Additionally, an optional `discipline` field provides the teaching axis for curated terms:
```typescript
discipline: S.optional(S.Literal("Game State", "Strategy", "Advanced Logic", "Resource Management"))
```

The `categories` array drives UI filtering/grouping. `discipline` is only relevant for
terms with rich teaching content (MDX overlay).

### Backfill: Full Historical on First Deploy

Run the extractor against all existing `raw_items` in BigQuery on first deploy. This
gives the glossary a strong frequency foundation from day one. Frequency weighting
naturally favors current terms as new batches flow through.

## Non-Goals

- Real-time search (Algolia/Typesense) — Firestore queries are sufficient for current scale
- User-submitted terms — Out of scope; review queue is operator-facing only
- Multi-language glossary — English only for now
