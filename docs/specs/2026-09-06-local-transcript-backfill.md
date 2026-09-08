# Local YouTube Transcript Backfill

**Date:** 2026-09-06
**Status:** Implemented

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
| **Transcript storage** | Structured entries + flat text | Store `transcript_entries` (array of `{offset, duration, lang, text}` in ms) for timing-aware consumers, plus flattened `transcript_text` for backward compatibility. Both live in the row `metadata` JSON blob |
| **Unavailable captions** | Write `'__unavailable__'` sentinel | Distinguishes "never tried" (null) from "tried, no captions" (sentinel). Script skips sentinel rows on re-runs |
| **Error handling** | Skip and retry next run | Network errors leave transcript fields as null — next run picks them up automatically |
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
apps/ingest/src/youtube/transcript.ts  ← TranscriptService, returns TranscriptEntry[]
```

The `TranscriptService` (`apps/ingest/src/youtube/transcript.ts`) returns `readonly TranscriptEntry[]` — one entry per caption cue with `offset` (ms), `duration` (ms), `lang`, and `text`. `flattenTranscript()` joins cue text into a single string for flat consumers.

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
  SET metadata = JSON_SET(
    JSON_SET(IFNULL(metadata, PARSE_JSON('{}')), '$.transcript_text', @flatText),
    '$.transcript_entries', PARSE_JSON(@entriesJson)
  )
  WHERE source = 'youtube' AND source_item_id = @videoId
```

When captions are unavailable, the same UPDATE writes `'__unavailable__'` to `transcript_text` and `NULL` to `transcript_entries`.

### Sentinel Values

| `transcript_text` value | `transcript_entries` | Meaning | Script behavior |
|------------------------|----------------------|---------|-----------------|
| `null` | `null` | Never fetched OR previous fetch failed (network error) | Fetch and update |
| `'__unavailable__'` | `null` | YouTube reports no captions for this video | Skip |
| (non-null, non-sentinel) | array | Transcript exists | Skip (not in discovery query) |

### Downstream Impact

`apps/ingest/src/transform/decision-trainer/pass-extraction.ts` reads the flattened transcript (`metadata.transcript_text`, falling back to `transcript`). It treats `'__unavailable__'` as null:

```ts
const raw = obj.transcript_text ?? obj.transcript;
const val = raw === "__unavailable__" ? null : raw;
```

The YouTube sources (`youtube-vod-source.ts`, `youtube-community-source.ts`, `youtube-creators-source.ts`) write both `transcript_entries` and flattened `transcript_text` into row metadata, so existing consumers keep working unchanged.

## Files to Create/Modify

### New Files

| File | Purpose |
|------|---------|
| `scripts/commands/transcripts.ts` | CLI subcommand: `pnpm ops transcripts backfill` |
| `scripts/lib/transcript-bq.ts` | BQ discovery query + single-row UPDATE (writes both transcript fields) |

### Modified Files

| File | Change |
|------|--------|
| `scripts/cli.ts` | Register `transcriptsCommand` |
| `apps/ingest/src/youtube/transcript.ts` | Return structured `TranscriptEntry[]`; add `flattenTranscript` |
| `apps/ingest/src/youtube/browser-fetch.ts` | Parse transcript XML (srv3 + classic) into entries with timing |
| `apps/ingest/src/youtube/index.ts` | Re-export `TranscriptEntry` / `flattenTranscript` |
| `apps/ingest/src/sources/youtube-vod-source.ts` | Write `transcript_entries` + flattened `transcript_text` |
| `apps/ingest/src/sources/youtube-community-source.ts` | Write `transcript_entries` + flattened `transcript_text` |
| `apps/ingest/src/sources/youtube-creators-source.ts` | Write `transcript_entries` + flattened `transcript_text` |
| `apps/ingest/src/transform/decision-trainer/pass-extraction.ts` | Handle `'__unavailable__'` sentinel |
| `apps/ingest/src/transform/glossary-refiner/extract-text.ts` | Handle `'__unavailable__'` sentinel |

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

- Discovery query: `JSON_VALUE(metadata, '$.transcript_text') IS NULL` across all `youtube` rows, grouped by `source_item_id` — excludes both sentinel (already processed) and non-null transcripts (already exist). Covers VOD, community, and creators content in one pass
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
