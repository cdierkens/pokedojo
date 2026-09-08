# Local YouTube Transcript Backfill

**Date:** 2026-09-06
**Status:** Draft

## Problem

YouTube's InnerTube API blocks all requests from data center IPs. The ingest pipeline runs on Cloud Run (GCP data center IPs), so transcript extraction silently fails — every VOD row written by the Cloud Run source has `metadata.transcript_text: null`.

The `youtube-transcript` package works fine from residential IPs. We need a local job that:
1. Discovers YouTube VOD rows with missing transcripts in BigQuery
2. Fetches transcripts from a residential IP
3. Writes them back to BigQuery

## Design Decisions

| Decision | Choice | Rationale |
|----------|--------|-----------|
| **Location** | CLI command in `scripts/commands/transcripts.ts` | Follows `scripts/lib/meta-bq.ts` precedent — documented exception for scripts/ to query BQ directly |
| **Write path** | Single-row BQ UPDATE per video | Simple, targeted, no risk of overwriting other metadata fields. ~1000 DML statements is negligible cost |
| **Unavailable captions** | Write `'__unavailable__'` sentinel | Distinguishes "never tried" (null) from "tried, no captions" (sentinel). Script skips sentinel rows on re-runs |
| **Error handling** | Skip and retry next run | Network errors leave transcript_text as null — next run picks them up automatically |
| **Concurrency** | 3 concurrent, 10 per batch, 5s inter-batch delay | ~360 videos/hour. Conservative enough to avoid rate limits on residential IP |

## Architecture

```
pnpm ops transcripts backfill
        │
        ▼
scripts/commands/transcripts.ts   ← @effect/cli subcommand
        │
        ▼
scripts/lib/transcript-bq.ts      ← BQ query (discovery) + UPDATE (write)
        │
        ▼
apps/ingest/src/youtube/transcript.ts  ← existing TranscriptService (youtube-transcript wrapper)
```

### Data Flow

```
BigQuery (discovery)
  SELECT source_item_id FROM raw_items
  WHERE source='youtube' AND content_type='vod_transcript'
    AND JSON_VALUE(metadata, '$.transcript_text') IS NULL
        │
        ▼
youtube-transcript (fetch, 3 concurrent)
        │
        ▼
BigQuery (write)
  UPDATE raw_items
  SET metadata = JSON_SET(metadata, '$.transcript_text', @transcript)
  WHERE source_item_id = @videoId
```

### Sentinel Values

| `transcript_text` value | Meaning | Script behavior |
|------------------------|---------|-----------------|
| `null` | Never fetched OR previous fetch failed (network error) | Fetch and update |
| `'__unavailable__'` | YouTube reports no captions for this video | Skip |
| (non-null, non-sentinel) | Transcript exists | Skip (not in discovery query) |

### Downstream Impact

`apps/ingest/src/transform/decision-trainer/pass-extraction.ts:126` reads `metadata.transcript_text`. It currently treats `null` as "no transcript." It needs a one-line change to also treat `'__unavailable__'` as null:

```ts
const val = obj.transcript_text === '__unavailable__' ? null : (obj.transcript_text ?? obj.transcript);
```

## Files to Create/Modify

### New Files

| File | Purpose |
|------|---------|
| `scripts/commands/transcripts.ts` | CLI subcommand: `pnpm ops transcripts backfill` |
| `scripts/lib/transcript-bq.ts` | BQ discovery query + single-row UPDATE |

### Modified Files

| File | Change |
|------|--------|
| `scripts/cli.ts` | Register `transcriptsCommand` |
| `apps/ingest/src/transform/decision-trainer/pass-extraction.ts` | Handle `'__unavailable__'` sentinel |

## CLI Interface

```
pnpm ops transcripts backfill [options]

Options:
  --limit <n>     Max videos to process per run (default: all)
  --batch <n>     Batch size (default: 10)
  --concurrency <n>  Concurrent fetches (default: 3)
  --delay <ms>    Inter-batch delay in ms (default: 5000)
  --dry-run       Show what would be fetched without fetching
  --json          Output JSON summary
```

### Output

```
Transcript Backfill
───────────────────
Found 847 videos needing transcripts

Processing batch 1/85 (10 videos)...
  ✓ abc123 — fetched (1,234 chars)
  ✓ def456 — fetched (987 chars)
  ✗ ghi789 — no captions (sentinel written)
  ✓ jkl012 — fetched (2,100 chars)
  ...

Summary:
  Fetched:     712
  Unavailable:  89
  Errors:       46
  Total:       847

  Errors logged to: /tmp/transcript-errors-2026-09-06.json
```

## Rate Limiting Strategy

- 3 concurrent `fetchTranscript()` calls within a batch
- 5 second delay between batches
- On HTTP 429 or rate-limit error: exponential backoff (10s, 20s, 40s), then skip the video
- On network error: skip the video (transcript_text stays null, retried next run)
- On "captions unavailable" from youtube-transcript: write sentinel, continue

## Idempotency

- Discovery query: `JSON_VALUE(metadata, '$.transcript_text') IS NULL` — excludes both sentinel (already processed) and non-null transcripts (already exist)
- Re-running after partial completion: only processes remaining null rows
- Re-running after full completion: 0 rows found, exits immediately
- Writing the same transcript twice: idempotent (same value overwrites)

## Scheduling

For cron-based scheduling on a local machine:
```bash
# Daily at 3am
0 3 * * * cd /path/to/pokedojo.pro && pnpm ops transcripts backfill --json >> /var/log/transcript-backfill.log 2>&1
```

For manual runs:
```bash
pnpm ops transcripts backfill              # process all
pnpm ops transcripts backfill --limit 50   # process 50
pnpm ops transcripts backfill --dry-run    # preview only
```
