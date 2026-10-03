# ADR 0010: BigQuery upsert write path for `raw_items`

- **Status:** Superseded by ADR 0011 (`0011-append-only-raw-items-write-path.md`).
  The MERGE path, DML admission control, and `BQ_MAX_CONCURRENT_DML` described
  below were removed. Rules on run-stable row identity and discovery dedupe
  still hold.
- **Date:** 2026-10-02
- **Supersedes:** the streaming-insert default introduced in #241

## Context

`raw_items` is written on every ingest `work` unit. Between 2026-09-25 and
2026-10-01 the pipeline executed **41,171 `MERGE` DML jobs averaging 20.2s
each** (max 206s):

```sql
SELECT COUNT(*) AS jobs,
       AVG(TIMESTAMP_DIFF(end_time, start_time, MILLISECOND))/1000 AS avg_s
FROM `region-us`.INFORMATION_SCHEMA.JOBS
WHERE creation_time >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 7 DAY)
  AND statement_type = 'MERGE';
-- 41,171 jobs | 20.2s avg | all targeting pokedojo_ingest.raw_items
```

Each job used only ~250 slot-seconds of real compute. The cost was per-job
scheduling overhead, not data volume. Because every work unit held the Cloud
Run instance open for ~20s, ingest cost was ~`$335/mo` against ~62x the free
tier.

The obvious fix — swap DML `MERGE` for streaming inserts — had already been
tried in #241 and rolled back for causing duplicate rows.

## Decision

Three rules, in priority order. The first is non-negotiable; the second and
third are performance rules with correctness preconditions.

### Rule 1 — Streaming inserts are banned for `raw_items`

`loadItems` (streaming insert) must not be used by any source that can
re-ingest an item it has already seen.

BigQuery's `insertId` de-duplication window is **one minute**, and Google
documents it as unreliable:

> When you supply `insertId` for an inserted row, BigQuery uses this ID to
> support best effort de-duplication **for up to one minute**. […]
> De-duplication offered by BigQuery is best effort, and it should not be
> relied upon as a mechanism to guarantee the absence of duplicates in your
> data.

> `insertId` — Insertion ID for best-effort deduplication. **This feature is
> not recommended**, and users seeking stronger insertion semantics are
> encouraged to use other mechanisms such as the BigQuery Write API.

Our sources re-run on daily/weekly schedules. A daily re-run lands roughly
86,400x outside the de-duplication window, so a duplicate row is *guaranteed*,
not merely possible. Streaming insert is a transport, not an upsert.

### Rule 2 — row identity must never embed a run-scoped value

Enforced repo-wide by `ingest/no-run-id-in-row-identity`, which covers both
`row_id` and `source_item_id` (together the identity used by `MERGE`), and
catches run ids interpolated into template literals, concatenated, or assigned
directly. It deliberately does not flag `run_id`, which should carry the run.

`row_id` is currently built as a run-scoped value in several sources:

```
row_id: `limitless:deck:${unit.id}:${ctx.runId}`      // limitless-decklist-source.ts:253
row_id: `limitless:play:${unit.id}:${ctx.runId}`      // limitless-play-decklist-source.ts:172
row_id: `reddit:post:${unit.id}:${ctx.runId}`         // reddit-posts-source.ts:141
row_id: `youtube:vod:${videoId}:${ctx.runId}`         // youtube-vod-source.ts:224
row_id: `${source}:${item.sourceItemId}:${runId}`     // bigquery/schema.ts:181
```

Because `row_id` changes every run, the streaming-insert `insertId` changes
every run, so de-duplication can never engage even inside the one-minute
window. This is the specific mechanism behind the historical duplicate-row
incidents in #141 (Reddit) and the VOD source.

`run_id` and `ingested_at` already record provenance per observation. They do
not belong in the row's identity.

### Rule 3 — DML `MERGE` must be batched above low volume

**Measure the largest run, never an average.** Cost scales with peak dispatch,
not mean dispatch: a source that no-ops on most days and dispatches 20k once
costs far more than one that writes 200 every day. tcgdex was briefly exempted on
an average-rows-per-run metric that reported ~16 rows/run by averaging across
frequent no-op runs, when a single production run dispatched **20,632 rows** —
roughly $36 and ~113 hours of Cloud Run instance time from one run alone. It is
batched. Any exemption decision must be re-derived from max rows per run.

`mergeItems` is the correct write path. Above low volume it must be called with
a batch, never with a single-element array. This rule is a cost rule, not a
correctness rule, and the threshold is measured rather than guessed: over 14 days
of production traffic, distinct items per run were ~75 for `youtube-community`,
~37 for `rss-feeds` podcast, ~16 for `limitless-meta`, ~9 for `twitter`, and
~10 or fewer for every other source. The two highest-volume sources,
`youtube-community` and `rss-feeds`, are now batched and are not on the
exemption list. At ~20s of fixed overhead per job, 9 rows
per run costs a fraction of a cent; batching it would add shared mutable state
and a flush lifecycle for no measurable saving. The exemption list lives beside
the rule in `packages/config/eslint.config.js`.

The current callers pass exactly one row, paying ~20s of job overhead per row:

```ts
.mergeItems([row], ["source_item_id", "source", "content_type"])  // limitless-decklist-source.ts:263
.mergeItems([row], ["source_item_id", "source", "content_type"])  // limitless-play-decklist-source.ts:179
.mergeItems([row], ["source", "source_item_id", "content_type"])  // youtube-vod-source.ts:234
```

Batching N rows per `MERGE ... USING UNNEST([...])` amortises the ~20s fixed
cost across N rows. The dedup semantics are unchanged, because upsert identity
is `(source_item_id, source, content_type)` and not per-row.

The read path already tolerates duplicate observations — `queryLatestPerItem`
and `dedupBySourceItem` both collapse with
`ROW_NUMBER() OVER (PARTITION BY source_item_id ORDER BY ingested_at DESC)`.
That tolerance is a safety net for historical residue, **not** permission to
write duplicates.

## One write service

Every incident in this ADR shared one root cause: **concurrent DML**, not MERGE
being the wrong statement. BigQuery runs at most 2 mutating DML statements
concurrently *per table* and queues up to 20; past that a statement fails with
"Resources exceeded during query execution: Too many DML statements outstanding
... limit is 20". Every source competes for that one queue on `raw_items`.

Before this ADR the write path had 18 independent `mergeItems` call sites: 16 of
them inlined the same identity tuple (14 one way, 2 another) instead of sharing
`MERGE_KEYS`, 4 invented their own batch size, and the `BigQueryIngest` service
exposed only two pass-through methods with no policy of its own. Eighteen authors
of write policy and no owner.

So the write path is consolidated into ONE authoritative service:

| concern | owner |
|---|---|
| row identity | `MERGE_KEYS`, shared by all 18 call sites |
| DML admission control | `MAX_CONCURRENT_DML_PER_INSTANCE` semaphore in `BigQueryIngest` |
| intra-batch dedup | `dedupeRowsByMergeKey`, with the dropped count logged |
| statement size | `chunkRowsForMerge`, on rendered SQL size |
| contention retry | `bqMergeRetrySchedule`, jittered |

The admission bound is `5 instances x 4 = 20`, at or below BigQuery's queue
ceiling, and lives in the write service rather than being repeated per source.
Override with `BQ_MAX_CONCURRENT_DML` if maxScale changes; the value is
validated, because a non-numeric value silently disables the bound (`NaN`
comparisons are always false) and a zero or negative value deadlocks every
write.

**Load-bearing invariant:** the semaphore only bounds DML if ONE semaphore exists
per process. It is therefore declared at **module scope** in `ingest.ts`, not
inside a Layer. A Layer-built semaphore would be safe today — `main.ts` builds
`BigQueryStack` once and `Layer.launch` materializes it for the process lifetime
— but a future refactor moving `Effect.provide(BigQueryStack)` into a
per-request handler would hand every request its own permits and silently
restore the unbounded behaviour. Module scope is immune to that, and also covers
the `scripts/*` entry points that construct `BigQueryIngestLive` themselves.

**Sizing.** Production sets `BQ_MAX_CONCURRENT_DML=3` (see `infra/ingest.ts`),
so maxScale 5 gives 5 x 3 = 15 and leaves headroom under the ceiling for
concurrent CLI scripts and transient overshoot. The in-code default is 4, i.e.
5 x 4 = 20, exactly the ceiling with none. `dml-admission.test.ts` asserts the
deployed product stays strictly below 20. The test parses `infra/ingest.ts`
directly, so bumping `maxInstanceCount` there without setting
`BQ_MAX_CONCURRENT_DML` fails it.

**Known coverage gap:** whether a permit is held across a *retry*. Observing it
needs more concurrent callers than permits with one statement mid-retry, and that
shape did not trigger `Effect.retry` in practice. The production behaviour is
correct — `withPermits` wraps the effect containing `.retry()` — but nothing
pins it.

## Consequences

- Cloud Run cost falls from ~`$335/mo` toward the free tier by removing the
  ~20s per-unit hold. This does not require the Cloud Run Jobs migration.
- `raw_items` stops accumulating duplicate rows. Measured residue to clean up
  at time of writing: `tcgdex/card` 100,803 duplicates over 15 runs,
  `limitless/deck_list` 70,549, `youtube/community_video` 28,582 over 158 runs.
  `youtube/vod_transcript`, the one source moved back to `mergeItems`, has
  **0 duplicates** — direct evidence that `MERGE` upserts correctly.
- All 15 previously-streaming sources have been migrated to `mergeItems`. Rule 1
  now has no exemptions; the batching exemption is limited to low-volume
  sources.

## Open follow-up (separate from this ADR)

Discovery does not de-duplicate the ids it emits. `limitless-decklist-source.ts`
accumulates `tournamentIds` across four `type=` tier queries with no `Set`
guard, so a tournament listed under more than one tier is scraped repeatedly.
On 2026-10-02 this produced **43 byte-identical rows** for deck `28250` in a
single run (`limitless-decklists-1790843401393`) — 43 duplicate work units,
43 duplicate fetches, 43 racing single-row `MERGE`s, 43 rows. Fixing this
multiplier is a prerequisite for the batching work in Rule 3 to pay off.