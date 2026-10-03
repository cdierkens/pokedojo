# ADR 0011: Append-only `raw_items` writes via the Storage Write API

- **Status:** Proposed — needs approval before implementation
- **Date:** 2026-10-02
- **Would amend:** [ADR 0010](0010-bigquery-upsert-write-path.md) Rule 1 and Rule 3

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

## Proposed decision

Adopt **B**.

1. Add `appendRows` to `BigQueryIngest` behind the existing
   `makeBigQueryIngest` seam; `mergeItems` keeps its signature and delegates.
2. Create `raw_items_since` (Pulumi `gcp.bigquery.Routine`, table-valued
   function) and `raw_items_latest` (`gcp.bigquery.Table` with `view`), both
   keyed on the full identity. Today `dedupBySourceItem` is opt-in and
   partitions on `source_item_id` only. Point watermarked readers in
   `bigquery/reader.ts` and `transform/bq-reader-live.ts` at the function and
   full reads at the view, then delete the opt-in flag. Verify pruning with a
   dry run (`totalBytesProcessed`) before and after.
3. Add a daily compaction job (Cloud Scheduler → ingest `/compact`) running the
   cutoff-bounded `DELETE`.
4. Amend ADR 0010: Rule 1 becomes "no legacy `insertAll`; appends must go
   through the Storage Write API and be read through `raw_items_since` /
   `raw_items_latest`". Rule 3
   (batch `MERGE`) and the `BQ_MAX_CONCURRENT_DML` semaphore are retired.
5. Retire `ingest/no-single-row-bq-merge`; add a lint rule banning
   reads of `raw_items` outside the function and view.

## Open questions

- Watermarked readers filter `ingested_at > @since`. A re-ingested, unchanged
  item gets a new `ingested_at` under both A and B. Should the writer skip rows
  whose `content_hash` already matches, to cut downstream re-transform work?
- Does `dedupeBy` first-wins vs latest-`ingested_at`-wins matter for any
  consumer? The function and view would make latest-wins the single rule.

## Guardrails (shipped independently)

Cost alerts on Cloud Run instance time and BigQuery bytes billed, and an opt-in
budget (`infra/billing.ts`). The Artifact Registry cleanup policy
(`infra/cicd.ts`) follows in a separate deploy. These fire regardless of which
option is chosen here.
