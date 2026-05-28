# Transformer Framework Specification

**Date:** 2026-05-27
**Status:** Approved
**Scope:** Shared multi-pass LLM pipeline framework for `apps/ingest`

---

## 1. Overview

Transformers are downstream processors that read raw data from BigQuery (`raw_items`) and produce structured, domain-specific output through multi-pass LLM pipelines. Each pass has a single responsibility, persists its output to a dedicated BQ table, and can be re-run independently.

### Initial Pipelines

| Pipeline | Passes | Trigger | Output Table(s) |
| --- | --- | --- | --- |
| Decision Trainer | 3 | Cron (post-tournament) | `vod_extractions`, `vod_annotations`, `decision_scenarios` |
| Newsletter (Dojo Dispatch) | 3 | Cron (weekly) | `newsletter_editions` |

---

## 2. Framework Design

### 2.1 Core Types

```typescript
/** A single transformation pass within a pipeline. */
interface Pass<TInput, TOutput, TError> {
  /** Human-readable pass name (used in logging, BQ table routing) */
  readonly name: string;

  /** BQ table where this pass writes its output */
  readonly outputTable: string;

  /** The transformation logic */
  readonly execute: (
    input: readonly TInput[],
    ctx: PassContext,
  ) => Effect.Effect<readonly TOutput[], TError>;

  /** Effect Schema for validating pass output before writing to BQ */
  readonly outputSchema: Schema.Schema<TOutput>;
}

/** Context available to every pass */
interface PassContext {
  /** The pipeline run ID (shared across all passes in one execution) */
  readonly runId: string;

  /** LLM service (configured per-pass via Layer) */
  readonly llm: GeminiServiceApi;

  /** Parameters from the trigger (date ranges, source filters, etc.) */
  readonly params: Record<string, unknown>;
}

/** A complete multi-pass pipeline definition. */
interface Pipeline<TRawInput> {
  /** Pipeline identifier (e.g., "decision-trainer", "newsletter") */
  readonly name: string;

  /** Ordered list of passes to execute */
  readonly passes: readonly Pass<unknown, unknown, unknown>[];

  /** Query to fetch input from BigQuery (reads from raw_items or prior pass tables) */
  readonly inputQuery: (params: Record<string, unknown>) => QueryParams;

  /** Cron schedule expression (Cloud Scheduler format) */
  readonly schedule?: string;
}
```

### 2.2 Pipeline Runner

```typescript
interface PipelineRunner {
  /**
   * Execute a pipeline, optionally starting from a specific pass.
   * - Reads input from BQ (raw_items or previous pass table)
   * - Runs passes sequentially (auto-chain)
   * - Writes each pass output to its dedicated BQ table
   * - Logs progress and errors per pass
   */
  readonly run: (options: {
    pipeline: Pipeline<unknown>;
    params?: Record<string, unknown>;
    startFromPass?: number; // 0-indexed, default 0
  }) => Effect.Effect<PipelineRunResult, PipelineRunError>;
}

interface PipelineRunResult {
  readonly runId: string;
  readonly passResults: readonly PassResult[];
  readonly status: "completed" | "completed_with_errors" | "failed";
}

interface PassResult {
  readonly passName: string;
  readonly inputCount: number;
  readonly outputCount: number;
  readonly duration: Duration;
  readonly errors: readonly string[];
}
```

### 2.3 Service Dependencies (Effect Layers)

```
PipelineRunner
  ├── BigQueryReader (reads raw_items or pass tables)
  ├── BigQueryIngest (writes pass outputs)
  ├── GeminiService (Vertex AI — configurable model per pass)
  └── RunTracker (optional — reuse existing for mutex/progress)
```

### 2.4 HTTP Endpoints

Added to the existing ingest server:

| Method | Path | Description |
| --- | --- | --- |
| POST | `/transform/:pipeline` | Run full pipeline (cron target) |
| POST | `/transform/:pipeline/pass/:passIndex` | Re-run a specific pass |

Request body:
```json
{
  "params": { "since": "2026-05-20", "source": "youtube" },
  "startFromPass": 0
}
```

---

## 3. Decision Trainer Pipeline

### 3.1 Pass 1 — Structural Extraction

**Input:** `raw_items` rows where `content_type = 'vod_transcript'`
**Output Table:** `vod_extractions`
**Model:** `gemini-2.0-flash` (fast, large context window for long transcripts)

**Job:** Convert raw transcript text into structured turn-by-turn game data.

Output schema per row:
```typescript
interface VodExtraction {
  readonly source_item_id: string;    // Links back to raw_items
  readonly run_id: string;
  readonly extracted_at: string;
  readonly match_metadata: {
    readonly player_a: string;
    readonly player_b: string;
    readonly deck_a: string;
    readonly deck_b: string;
    readonly event: string;
    readonly stage: string;           // "Top 8", "Finals", etc.
  };
  readonly turns: readonly Turn[];
}

interface Turn {
  readonly turn_number: number;
  readonly player: string;
  readonly actions: readonly Action[];
  readonly board_state_delta?: string; // Optional narration of state change
}

interface Action {
  readonly action_type: "play_card" | "attach_energy" | "use_ability" | "attack" | "retreat" | "evolve" | "bench" | "other";
  readonly card_name: string;
  readonly sub_actions?: readonly string[];
  readonly notes?: string;
}
```

### 3.2 Pass 2 — Strategic Annotation

**Input:** `vod_extractions` rows
**Output Table:** `vod_annotations`
**Model:** `gemini-2.0-pro` (stronger reasoning for strategic analysis)

**Job:** Apply Developer Rules and strategic heuristics to each turn. Flag decision points.

Prompt context includes:
- The structured turn data from Pass 1
- Developer Rules from `docs/knowledge-base/core-concepts.md`
- Deck-specific strategy from `docs/research/pro-guides/`
- Card database context (abilities, HP, attack costs)

Output schema:
```typescript
interface VodAnnotation {
  readonly source_item_id: string;
  readonly run_id: string;
  readonly annotated_at: string;
  readonly match_metadata: VodExtraction["match_metadata"];
  readonly annotated_turns: readonly AnnotatedTurn[];
  readonly key_decision_points: readonly DecisionPoint[];
}

interface AnnotatedTurn {
  readonly turn_number: number;
  readonly player: string;
  readonly actions: readonly Action[];
  readonly sequencing_audit: {
    readonly status: "optimal" | "suboptimal" | "critical_error";
    readonly rules_applied: readonly string[];  // e.g., ["Sequencing", "Information First"]
    readonly explanation?: string;
  };
  readonly strategic_notes?: string;
}

interface DecisionPoint {
  readonly turn_number: number;
  readonly player: string;
  readonly decision_type: "sequencing" | "prize_mapping" | "energy_routing" | "bench_positioning" | "tempo" | "resource_management";
  readonly context: string;           // What's happening
  readonly optimal_play: string;      // What the pro did (or should have done)
  readonly why: string;               // Developer Rule explanation
  readonly difficulty: "beginner" | "intermediate" | "advanced";
}
```

### 3.3 Pass 3 — Scenario Generation

**Input:** `vod_annotations` rows
**Output Table:** `decision_scenarios`
**Model:** `gemini-2.0-pro` (structured output + reasoning)

**Job:** Convert flagged decision points into XState-compatible training scenarios.

Output schema:
```typescript
interface DecisionScenario {
  readonly scenario_id: string;       // Stable ID: `${source_item_id}:turn-${n}`
  readonly source_item_id: string;
  readonly run_id: string;
  readonly generated_at: string;

  // Context
  readonly event_name: string;
  readonly players: { a: string; b: string };
  readonly decks: { a: string; b: string };
  readonly turn_number: number;
  readonly difficulty: "beginner" | "intermediate" | "advanced";

  // The scenario
  readonly setup: {
    readonly board_state_description: string;
    readonly hand_description: string;
    readonly prizes_taken: { a: number; b: number };
    readonly narrative: string;        // "It's Turn 5. You're playing Dragapult into Mega Lucario..."
  };

  readonly prompt: string;             // The question posed to the learner

  readonly choices: readonly Choice[];

  readonly explanation: {
    readonly correct_choice_index: number;
    readonly developer_rule: string;
    readonly full_explanation: string;
    readonly follow_up_line: string;   // What happens next if you play correctly
  };
}

interface Choice {
  readonly label: string;              // Short action description
  readonly detail: string;             // Longer explanation of what this does
  readonly is_correct: boolean;
  readonly feedback: string;           // Shown when selected
}
```

---

## 4. Newsletter Pipeline (Refactor)

The existing `summarize` pipeline (cluster → rank → write) is refactored into the framework:

| Pass | Name | Input | Output Table |
| --- | --- | --- | --- |
| 0 | Cluster | `raw_items` (last 7 days, non-card) | (intermediate, in-memory) |
| 1 | Rank | Clustered items | (intermediate, in-memory) |
| 2 | Write Edition | Ranked clusters | `newsletter_editions` |

**Note:** The newsletter pipeline is simpler — intermediate results don't need persistence since it runs weekly on fresh data. Only the final edition is written to BQ. The framework supports this via passes that don't declare an `outputTable` (in-memory only).

---

## 5. BigQuery Storage Design

### 5.1 Storage Principles

| Principle | Decision | Rationale |
| --- | --- | --- |
| Write strategy | **Append-only** | Preserves full history of every pass execution. Query latest via `ROW_NUMBER() OVER (PARTITION BY source_item_id ORDER BY {timestamp} DESC)` — same pattern as `raw_items.queryLatestPerItem`. |
| Partitioning | **By ingestion timestamp** | Matches time-based access patterns ("what did we generate this week?"). Consistent with `raw_items`. |
| Pass linkage | **Hybrid** | Auto-chain passes data in-memory for speed. Independent re-runs read from the prior pass's BQ table. |
| Prompt traceability | **`prompt_hash` column** | SHA-256 of prompt template text. Enables A/B comparison and auditing without a versioning system. Lookup via git history. |
| Lifecycle | **`status` column** | `draft` → `approved` / `rejected`. Only `approved` rows are candidates for future Firestore promotion. |

### 5.2 Table Schemas

#### `vod_extractions`
Partitioned by: `extracted_at` (DAY)

| Column | Type | Description |
| --- | --- | --- |
| row_id | STRING | `{source_item_id}:{run_id}` |
| source_item_id | STRING | FK to raw_items |
| run_id | STRING | Pipeline run ID |
| prompt_hash | STRING | SHA-256 of the extraction prompt template |
| extracted_at | TIMESTAMP | When extraction ran (partition key) |
| match_metadata | JSON | Players, decks, event, stage |
| turns | JSON | Array of Turn objects |
| turn_count | INT64 | Number of turns extracted |

#### `vod_annotations`
Partitioned by: `annotated_at` (DAY)

| Column | Type | Description |
| --- | --- | --- |
| row_id | STRING | `{source_item_id}:{run_id}` |
| source_item_id | STRING | FK to raw_items |
| run_id | STRING | Pipeline run ID |
| prompt_hash | STRING | SHA-256 of the annotation prompt template |
| annotated_at | TIMESTAMP | When annotation ran (partition key) |
| match_metadata | JSON | Players, decks, event |
| annotated_turns | JSON | Turns with sequencing audits |
| decision_points | JSON | Flagged decision points |
| decision_point_count | INT64 | Number of scenarios flagged |

#### `decision_scenarios`
Partitioned by: `generated_at` (DAY)

| Column | Type | Description |
| --- | --- | --- |
| scenario_id | STRING | Stable: `{source_item_id}:turn-{n}` |
| source_item_id | STRING | FK to raw_items |
| run_id | STRING | Pipeline run ID |
| prompt_hash | STRING | SHA-256 of the scenario generation prompt |
| generated_at | TIMESTAMP | When generation ran (partition key) |
| event_name | STRING | Tournament name |
| difficulty | STRING | beginner/intermediate/advanced |
| scenario | JSON | Full DecisionScenario object |
| status | STRING | `draft` / `approved` / `rejected` |

#### `newsletter_editions`
Partitioned by: `generated_at` (DAY)

| Column | Type | Description |
| --- | --- | --- |
| edition_id | STRING | `dojo-dispatch-{date}` |
| run_id | STRING | Pipeline run ID |
| prompt_hash | STRING | SHA-256 of the write-edition prompt |
| generated_at | TIMESTAMP | When generation ran (partition key) |
| edition | JSON | Full NewsletterEdition object |
| status | STRING | `draft` / `published` |

---

## 6. Error Types

```typescript
// Framework errors
class PipelineNotFoundError extends Data.TaggedError("PipelineNotFoundError")<{ pipeline: string }> {}
class PassExecutionError extends Data.TaggedError("PassExecutionError")<{ pass: string; message: string; cause?: unknown }> {}
class PassValidationError extends Data.TaggedError("PassValidationError")<{ pass: string; message: string }> {}

// Reused from existing
// GeminiApiError, GeminiAuthError, GeminiParseError
// BigQueryReadError, BigQueryWriteError, BigQueryDecodeError
```

---

## 7. Deployment

- **No new Cloud Run service** — transformers are new endpoints on the existing ingest service
- **Cloud Scheduler jobs:** one per pipeline (`transform-newsletter-weekly`, `transform-decision-trainer-post-tournament`)
- **Vertex AI:** Already configured via ADC — no new infrastructure needed

---

## 8. Out of Scope

- Firestore promotion (future: `promote` command for approved scenarios)
- Web app rendering of scenarios (The Lab frontend)
- Card database enrichment for Pass 2 context (uses existing `tcgdex` raw_items for now)
- Human review UI (use BQ console or Looker Studio to review `status: draft` rows)
- Additional LLM providers beyond Vertex AI
