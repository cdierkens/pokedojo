# ADR 0011: Append-only `raw_items` writes via the Storage Write API

- **Status:** Accepted (2026-10-03)
- **Date:** 2026-10-02
- **Amends:** [ADR 0010](0010-bigquery-upsert-write-path.md) Rule 1 and Rule 3

## Context

Measured 2026-10-02, after batching (ADR 0010) shipped:

| | before batching | after batching |
|---|---|---|
| `MERGE` jobs / hour | ~250 | ~10–20 |
| rows / job | 0.8 | 12–60 |
| queue wait / job | ~13 s | ~0.5 s |
| execution / job | ~28 s | ~3–5 s |
| ingest Cloud Run instance time | ~24 h/day | ~1 h/day |

Cost is back under target. Latency is not: a write still takes **3–5 s**, and
this is the floor for BigQuery DML, not something more tuning can remove.
`raw_items` is **60 MB / 52k rows**. Every second of each `MERGE` is job
scheduling, and the table permits only 2 concurrent mutating statements with 20
queued. Under load, queueing comes back. That is what held a Cloud Run
instance open 24/7 and created the original bill.

BigQuery is billed on-demand, by bytes scanned, with no reservation. Slot-time
figures from `INFORMATION_SCHEMA.JOBS` overstate cost by orders of magnitude and
should not be used to estimate spend.

## Options

**A. Keep batched `MERGE` (status quo).** Cheap now. Writes take 3–5 s and still
contend on the per-table DML queue. Each burst of parallel work units risks
the queueing regime again; `BQ_MAX_CONCURRENT_DML` bounds the risk but does
not remove it.

**B. Append-only writes through the Storage Write API, deduplicated on read (recommended).**
- Write path: `@google-cloud/bigquery-storage` managed writer on the `_default`
  stream. Appends are ~10–100 ms, no DML jobs, no per-table queue.
  Pricing: $0.025/GiB, first 2 TiB/mo free; current volume is MBs/day.
- Read path: newest row per identity `(source_item_id, source, content_type)`
  via `QUALIFY ROW_NUMBER() OVER (PARTITION BY … ORDER BY ingested_at DESC) = 1`.
  A plain view would kill partition pruning: BigQuery cannot push the
  readers' `ingested_at > @since` filter below a window that is not partitioned
  on `ingested_at`, so every watermarked read would scan the whole table.
  Instead, a table function `raw_items_since(since TIMESTAMP)` applies the
  `ingested_at` filter first and dedups the pruned slice. That is correct for
  incremental reads: any newer version of an identity is also inside the
  slice. Full reads use a `raw_items_latest` view. Scans bill bytes read
  (10 MB minimum per query), so a full read of the 60 MB table bills ~60 MB plus
  any duplicates not yet compacted. That is still well inside the free tier.
- Compaction: one scheduled DML `DELETE` per day removes rows that are not the
  newest for their identity, limited to rows older than a cutoff (e.g. 3 h).
  `CREATE OR REPLACE TABLE … AS SELECT` is ruled out: it would drop rows
  appended while it runs, and it rebuilds the table from the query, losing
  partitioning, clustering and REQUIRED modes. The cutoff keeps the `DELETE`
  away from in-flight appends and recently streamed rows. One DML job/day
  instead of hundreds.
- Duplicates become expected and harmless rather than a correctness bug, which
  removes the failure mode behind ADR 0010 Rule 1.

**C. BigQuery CDC upsert (`_CHANGE_TYPE` + primary key on the Storage Write API).**
Writes are fast and upsert semantics are kept, but background apply jobs are
billed, `max_staleness` must be tuned, and CDC tables restrict DML and some
partitioning/clustering choices. Most moving parts for a 60 MB table.

**D. Move the raw store to Firestore.** A deterministic doc ID gives a native
upsert in ~10–50 ms. But `bq-reader-live.ts` filters on JSON metadata, and the
analysis scripts use SQL, so both would need rewriting or an export pipeline.
That is the largest migration.

## Decision

Adopt **B**, with the following refinements from prototyping against a scratch
copy of `raw_items` (2026-10-03):

- **Measured:** after a ~0.5 s connection setup (once per instance), an
  append of 200 rows takes **~60 ms**. That compares with ~3–5 s per `MERGE`.
  JSON `metadata`, `tags` and timestamps round-trip unchanged.
- **Append everything.** The writer does not check whether content changed.
  Re-ingesting an unchanged item writes a new row, just as `MERGE` re-stamped
  `ingested_at`, so transformer watermark behaviour is unchanged. Skipping
  unchanged rows via `content_hash` can be added later as an optimisation.

### One write path

`BigQueryIngest.appendItems(rows)` is the only way rows reach `raw_items`.
`loadItems` (legacy `insertAll`), `mergeItems`, `MERGE_KEYS`, the DML semaphore
and `BQ_MAX_CONCURRENT_DML` are removed. Within one call, rows that share an
identity are collapsed (last wins), so a single append never ties with itself.

### One read path

Every read goes through `latestRawItems()` in `apps/ingest/src/bigquery/raw-items.ts`.
It returns a relation (a subquery plus parameters) that holds only the newest
row per identity `(source_item_id, source, content_type)`. Its options are
restricted to filters that are safe to apply before deduplication: `ingested_at`
bounds, which keep partition pruning, plus `source` and `content_type`, which
are identity columns. Callers put every other filter (metadata, `published_at`,
`category`) in their own outer `WHERE`. The type of the options makes it
impossible to filter content before deduplicating, which would return a stale
version. A lower bound on `ingested_at` is exact: any newer version of an
identity also falls inside the slice.

This replaces the `dedupBySourceItem` opt-in, and fixes `queryLatestPerItem`,
which deduplicated by `source_item_id` alone and so collapsed different sources
that share an ID. It also covers the readers that did not deduplicate at all:
`queryItems`, the non-opt-in transformer path, the `newsletter` CLI and the
scripts.

### Compaction

`POST /compact`, run daily by Cloud Scheduler, executes one `DELETE` of every
row that has a newer version of the same identity. It needs no cutoff:

- Storage Write API (gRPC) rows can be modified by DML straight away; this was
  verified on fresh appends.
- The `DELETE` only removes rows that are already superseded, so an append
  running concurrently can only add more superseded rows. It cannot cause a
  current row to be lost.

`CREATE OR REPLACE TABLE … AS SELECT` is ruled out for the reasons in option B.
After the `DELETE`, the endpoint logs the remaining rows and duplicates. An
alert fires after ~25 hours with no successful compaction, i.e. one missed
daily run (Cloud Monitoring caps an absence condition's duration plus
alignment period at 25h). Readers
deduplicate anyway, so a missed run costs storage, not correctness.

### Enforcement

ESLint `ingest/raw-items-access` (AST-only, no type information) reports any
statically resolvable `raw_items` string, `BIGQUERY_TABLE` lookup, or
`.table(...)` call with a non-static name outside `bigquery/raw-items.ts`,
`bigquery/ingest.ts` and test files.
`ingest/no-single-row-bq-merge` is retired along with its allowlist. ADR 0010
Rule 2 (no `run_id` in identity) and Rule 4 (deduplicate discovered IDs) still
apply; Rules 1 and 3 are superseded by this ADR.

## Open questions

- Does any consumer depend on `dedupeBy` keeping the first observation, now that
  reads always take the latest by `ingested_at`? No consumer is known to.
- The live table's columns are all NULLABLE, while Pulumi declares several
  REQUIRED. An earlier CTAS dedupe probably caused this drift. Reconcile it
  separately.

## Guardrails (shipped independently)

Cost alerts on Cloud Run instance time and BigQuery bytes billed, and an opt-in
budget (`infra/billing.ts`). The Artifact Registry cleanup policy
(`infra/cicd.ts`) follows in a separate deploy. These fire regardless of which
option is chosen here.
