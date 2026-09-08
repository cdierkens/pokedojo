# Local YouTube Transcript Backfill — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a `pnpm ops transcripts backfill` CLI command that fetches missing YouTube transcripts from a residential IP and writes them back to BigQuery.

**Architecture:** New CLI subcommand in `scripts/commands/transcripts.ts` backed by a BQ helper in `scripts/lib/transcript-bq.ts`. Uses the existing `makeTranscriptService()` from `apps/ingest/src/youtube/transcript.ts` for fetching. Writes transcripts via single-row BQ UPDATE statements. Treats unavailable captions with a `'__unavailable__'` sentinel to prevent re-fetching.

**Tech Stack:** TypeScript, Effect 3.21.2, `@effect/cli`, `@google-cloud/bigquery`, `youtube-transcript`, Vitest

---

## File Map

| File | Action | Purpose |
|------|--------|---------|
| `scripts/lib/transcript-bq.ts` | Create | BQ discovery query + single-row UPDATE |
| `scripts/lib/transcript-bq.test.ts` | Create | Unit tests for BQ helper |
| `scripts/commands/transcripts.ts` | Create | CLI subcommand with backfill logic |
| `scripts/cli.ts` | Modify | Register `transcriptsCommand` |
| `apps/ingest/src/transform/decision-trainer/pass-extraction.ts` | Modify | Handle `'__unavailable__'` sentinel |
| `apps/ingest/src/transform/glossary-refiner/extract-text.ts` | Modify | Handle `'__unavailable__'` sentinel |

---

### Task 1: BQ Helper — Types and Discovery Query

**Files:**
- Create: `scripts/lib/transcript-bq.ts`
- Create: `scripts/lib/transcript-bq.test.ts`

- [ ] **Step 1: Create the BQ helper with types and discovery query**

```typescript
// scripts/lib/transcript-bq.ts
/**
 * BigQuery helpers for transcript backfill.
 *
 * Discovers YouTube VOD rows with missing transcripts and writes
 * fetched transcripts back via single-row UPDATE.
 */
import { BigQuery } from "@google-cloud/bigquery";

const DATASET = process.env.BIGQUERY_DATASET ?? "pokedojo_ingest";
const TABLE = process.env.BIGQUERY_TABLE ?? "raw_items";

export const UNAVAILABLE_SENTINEL = "__unavailable__";

export interface TranscriptCandidate {
  readonly sourceItemId: string;
  readonly title: string;
}

export interface BackfillSummary {
  readonly errors: ReadonlyArray<{ videoId: string; error: string }>;
  readonly fetched: number;
  readonly total: number;
  readonly unavailable: number;
}

/**
 * Discover YouTube VOD rows where transcript_text is null.
 * Returns video IDs and titles for fetching.
 */
export async function discoverMissingTranscripts(
  opts?: { limit?: number },
): Promise<readonly TranscriptCandidate[]> {
  const bq = new BigQuery();
  const limit = opts?.limit;
  const limitClause = limit != null ? `LIMIT ${limit}` : "";

  const sql = `
    SELECT
      source_item_id,
      title
    FROM \`${DATASET}.${TABLE}\`
    WHERE source = 'youtube'
      AND content_type = 'vod_transcript'
      AND JSON_VALUE(metadata, '$.transcript_text') IS NULL
    ORDER BY ingested_at DESC
    ${limitClause}
  `;

  const [rows] = await bq.query({ query: sql });
  const candidates: TranscriptCandidate[] = [];

  for (const raw of rows) {
    if (typeof raw !== "object" || raw === null) continue;
    const row: Record<string, unknown> = { ...raw };
    const sourceItemId =
      typeof row.source_item_id === "string" ? row.source_item_id : null;
    const title = typeof row.title === "string" ? row.title : "";
    if (sourceItemId === null) continue;
    candidates.push({ sourceItemId, title });
  }

  return candidates;
}
```

- [ ] **Step 2: Verify the file compiles**

Run: `pnpm --filter @pokedojo/web typecheck` (or `pnpm typecheck` if available)
Expected: No errors from the new file

- [ ] **Step 3: Commit**

```bash
git add scripts/lib/transcript-bq.ts
git commit -m "feat(scripts): add BQ discovery query for transcript backfill"
```

---

### Task 2: BQ Helper — Update Function

**Files:**
- Modify: `scripts/lib/transcript-bq.ts`

- [ ] **Step 1: Add the single-row UPDATE function**

Add to `scripts/lib/transcript-bq.ts`:

```typescript
/**
 * Write a transcript (or sentinel) back to BigQuery for a single video.
 * Updates the metadata JSON blob's transcript_text field.
 */
export async function updateTranscript(
  videoId: string,
  transcript: string,
): Promise<void> {
  const bq = new BigQuery();

  const sql = `
    UPDATE \`${DATASET}.${TABLE}\`
    SET metadata = JSON_SET(COALESCE(metadata, '{}'), '$.transcript_text', @transcript)
    WHERE source = 'youtube'
      AND source_item_id = @videoId
      AND content_type = 'vod_transcript'
  `;

  await bq.query({
    params: { transcript, videoId },
    query: sql,
  });
}
```

- [ ] **Step 2: Verify the file compiles**

Run: `pnpm typecheck`
Expected: No errors

- [ ] **Step 3: Commit**

```bash
git add scripts/lib/transcript-bq.ts
git commit -m "feat(scripts): add BQ update function for transcript backfill"
```

---

### Task 3: CLI Command — Basic Structure

**Files:**
- Create: `scripts/commands/transcripts.ts`

- [ ] **Step 1: Create the CLI command with options**

```typescript
// scripts/commands/transcripts.ts
/**
 * `pnpm ops transcripts backfill` — Fetch missing YouTube transcripts locally.
 *
 * YouTube's InnerTube API blocks data center IPs. This command runs from
 * a residential IP to fetch transcripts for VODs that were ingested by
 * the Cloud Run pipeline but lack transcript text.
 */
import { Command, Options } from "@effect/cli";
import { Effect } from "effect";

import {
  type BackfillSummary,
  discoverMissingTranscripts,
  UNAVAILABLE_SENTINEL,
  updateTranscript,
} from "../lib/transcript-bq.js";

import { makeTranscriptService, TranscriptFetchError } from "../../apps/ingest/src/youtube/index.js";

// --- Options ---

const limitOption = Options.integer("limit").pipe(
  Options.withAlias("l"),
  Options.optional,
  Options.withDescription("Max videos to process per run (default: all)"),
);

const batchOption = Options.integer("batch").pipe(
  Options.withDefault(10),
  Options.withDescription("Batch size (default: 10)"),
);

const concurrencyOption = Options.integer("concurrency").pipe(
  Options.withDefault(3),
  Options.withDescription("Concurrent transcript fetches (default: 3)"),
);

const delayOption = Options.integer("delay").pipe(
  Options.withDefault(5000),
  Options.withDescription("Inter-batch delay in ms (default: 5000)"),
);

const dryRunOption = Options.boolean("dry-run").pipe(
  Options.withDefault(false),
  Options.withDescription("Show what would be fetched without fetching"),
);

const jsonOption = Options.boolean("json").pipe(
  Options.withDefault(false),
  Options.withDescription("Output JSON summary"),
);

// --- Helpers ---

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

function formatSummary(summary: BackfillSummary): string {
  const lines: string[] = [];
  lines.push("");
  lines.push("Summary:");
  lines.push(`  Fetched:     ${summary.fetched}`);
  lines.push(`  Unavailable: ${summary.unavailable}`);
  lines.push(`  Errors:      ${summary.errors.length}`);
  lines.push(`  Total:       ${summary.total}`);
  if (summary.errors.length > 0) {
    lines.push("");
    lines.push("Errors (will retry on next run):");
    for (const e of summary.errors.slice(0, 20)) {
      lines.push(`  ${e.videoId}: ${e.error}`);
    }
    if (summary.errors.length > 20) {
      lines.push(`  ... and ${summary.errors.length - 20} more`);
    }
  }
  return lines.join("\n");
}

// --- Command ---

export const transcriptsCommand = Command.make(
  "transcripts",
  {
    batch: batchOption,
    concurrency: concurrencyOption,
    delay: delayOption,
    dryRun: dryRunOption,
    json: jsonOption,
    limit: limitOption,
  },
  ({ batch, concurrency, delay, dryRun, json, limit }) =>
    Effect.gen(function* () {
      const limitValue = limit._tag === "Some" ? limit.value : undefined;

      yield* Effect.log("Discovering videos needing transcripts...");
      const candidates = yield* Effect.tryPromise({
        catch: (err) => new Error(`Discovery query failed: ${String(err)}`),
        try: () => discoverMissingTranscripts({ limit: limitValue }),
      });

      if (candidates.length === 0) {
        yield* Effect.log("No videos found with missing transcripts.");
        return;
      }

      yield* Effect.log(`Found ${candidates.length} videos needing transcripts.`);

      if (dryRun) {
        for (const c of candidates) {
          yield* Effect.log(`  ${c.sourceItemId} — ${c.title}`);
        }
        return;
      }

      // Process in batches with controlled concurrency
      const transcript = makeTranscriptService();
      const errors: Array<{ videoId: string; error: string }> = [];
      let fetched = 0;
      let unavailable = 0;

      for (let i = 0; i < candidates.length; i += batch) {
        const chunk = candidates.slice(i, i + batch);
        const batchNum = Math.floor(i / batch) + 1;
        const totalBatches = Math.ceil(candidates.length / batch);

        yield* Effect.log(`\nProcessing batch ${batchNum}/${totalBatches} (${chunk.length} videos)...`);

        // Process chunk with limited concurrency
        const results = yield* Effect.all(
          chunk.map((candidate) =>
            Effect.gen(function* () {
              const result = yield* Effect.tryPromise({
                catch: (err) => ({
                  error: err instanceof TranscriptFetchError ? err.message : String(err),
                  videoId: candidate.sourceItemId,
                }),
                try: async () => {
                  const text = await Effect.runPromise(transcript.getTranscript(candidate.sourceItemId));
                  return { text, videoId: candidate.sourceItemId };
                },
              });

              // If tryPromise caught, result is { error, videoId }
              if ("error" in result) {
                return result;
              }

              // Write to BQ
              const valueToWrite = result.text ?? UNAVAILABLE_SENTINEL;
              await updateTranscript(result.videoId, valueToWrite);

              return {
                chars: result.text?.length ?? 0,
                unavailable: result.text === null,
                videoId: result.videoId,
              };
            }).pipe(
              Effect.catchAll((err) =>
                Effect.succeed({
                  error: String(err),
                  videoId: candidate.sourceItemId,
                }),
              ),
            ),
          ),
          { concurrency },
        );

        // Tally results
        for (const r of results) {
          if ("error" in r) {
            errors.push({ error: r.error, videoId: r.videoId });
            yield* Effect.log(`  ✗ ${r.videoId} — error: ${r.error}`);
          } else if (r.unavailable) {
            unavailable++;
            yield* Effect.log(`  ○ ${r.videoId} — no captions (sentinel written)`);
          } else {
            fetched++;
            yield* Effect.log(`  ✓ ${r.videoId} — fetched (${r.chars} chars)`);
          }
        }

        // Inter-batch delay (skip after last batch)
        if (i + batch < candidates.length) {
          yield* Effect.tryPromise({
            catch: () => new Error("Sleep interrupted"),
            try: () => sleep(delay),
          });
        }
      }

      const summary: BackfillSummary = {
        errors,
        fetched,
        total: candidates.length,
        unavailable,
      };

      if (json) {
        yield* Effect.sync(() => console.log(JSON.stringify(summary, null, 2)));
      } else {
        yield* Effect.log(formatSummary(summary));
      }
    }),
).pipe(
  Command.withDescription("Fetch missing YouTube transcripts from a residential IP"),
);
```

- [ ] **Step 2: Verify the file compiles**

Run: `pnpm typecheck`
Expected: No errors

- [ ] **Step 3: Commit**

```bash
git add scripts/commands/transcripts.ts
git commit -m "feat(scripts): add transcripts backfill CLI command"
```

---

### Task 4: Register Command in CLI

**Files:**
- Modify: `scripts/cli.ts:16-26`

- [ ] **Step 1: Add import and register the command**

Add import at line 16 (after existing imports):
```typescript
import { transcriptsCommand } from "./commands/transcripts.js";
```

Add `transcriptsCommand` to the `withSubcommands` array at line 26:
```typescript
Command.withSubcommands([auditKataCommand, cardsCommand, clearStaleCommand, metaCommand, statusCommand, transcriptsCommand, triggerCommand]),
```

- [ ] **Step 2: Verify it compiles and shows up in help**

Run: `pnpm typecheck`
Expected: No errors

Run: `pnpm ops --help`
Expected: `transcripts` appears in the command list

- [ ] **Step 3: Commit**

```bash
git add scripts/cli.ts
git commit -m "feat(scripts): register transcripts command in ops CLI"
```

---

### Task 5: Sentinel Handling — Downstream Consumers

**Files:**
- Modify: `apps/ingest/src/transform/decision-trainer/pass-extraction.ts:126`
- Modify: `apps/ingest/src/transform/glossary-refiner/extract-text.ts:26`

- [ ] **Step 1: Update pass-extraction.ts to handle sentinel**

At `apps/ingest/src/transform/decision-trainer/pass-extraction.ts:126`, change:
```typescript
  const val = obj.transcript_text ?? obj.transcript;
```
to:
```typescript
  const raw = obj.transcript_text ?? obj.transcript;
  const val = raw === "__unavailable__" ? null : raw;
```

And on line 127, the existing check `typeof val === "string" && val.length > 0` already handles `null` correctly — no further change needed.

- [ ] **Step 2: Update extract-text.ts to handle sentinel**

At `apps/ingest/src/transform/glossary-refiner/extract-text.ts:26`, change:
```typescript
  const text = typeof meta[fieldName] === "string" ? meta[fieldName] : undefined;
```
to:
```typescript
  const raw = typeof meta[fieldName] === "string" ? meta[fieldName] : undefined;
  const text = raw === "__unavailable__" ? undefined : raw;
```

- [ ] **Step 3: Verify typecheck passes**

Run: `pnpm typecheck`
Expected: No errors

- [ ] **Step 4: Commit**

```bash
git add apps/ingest/src/transform/decision-trainer/pass-extraction.ts apps/ingest/src/transform/glossary-refiner/extract-text.ts
git commit -m "fix(transform): handle __unavailable__ sentinel in transcript consumers"
```

---

### Task 6: Manual Verification

- [ ] **Step 1: Run dry-run to verify discovery query works**

```bash
pnpm ops transcripts backfill --dry-run --limit 5
```

Expected: Lists 5 YouTube VOD videos with null transcripts (or "No videos found" if all are already populated)

- [ ] **Step 2: Run a single-video backfill**

```bash
pnpm ops transcripts backfill --limit 1
```

Expected: Fetches one transcript, writes it to BQ, prints summary

- [ ] **Step 3: Verify idempotency — run again with same limit**

```bash
pnpm ops transcripts backfill --limit 1
```

Expected: Either finds 0 candidates (if transcript was written) or retries the same video (if it had a network error). The previously-fetched video should not appear.

- [ ] **Step 4: Verify BQ has the transcript**

```bash
bq query --use_legacy_sql=false \
  "SELECT source_item_id, JSON_VALUE(metadata, '$.transcript_text') as transcript
   FROM pokedojo_ingest.raw_items
   WHERE source = 'youtube' AND content_type = 'vod_transcript'
   AND JSON_VALUE(metadata, '$.transcript_text') IS NOT NULL
   AND JSON_VALUE(metadata, '$.transcript_text') != '__unavailable__'
   LIMIT 5"
```

Expected: Shows videos with non-null, non-sentinel transcript text
