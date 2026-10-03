---
name: querying-bigquery
description: Use when you need to check what data exists in BigQuery, verify ingest results, or run ad-hoc queries against production data.
---

# Querying BigQuery

## Connection

- **Project:** `pokemon-496719`
- **Dataset:** `pokedojo_ingest`
- **Table:** `raw_items`

## Append-only: deduplicate every ad-hoc read

`raw_items` is append-only (ADR 0011). Every re-ingest adds a new version of an
item; a daily compaction deletes superseded ones, so between compactions the
table holds several rows per item. Raw `COUNT(*)` over-counts. Keep the newest
version per identity `(source_item_id, source, content_type)` with:

```sql
QUALIFY ROW_NUMBER() OVER (
  PARTITION BY source_item_id, source, content_type
  ORDER BY ingested_at DESC, content_hash DESC, run_id DESC
) = 1
```

App code must not hand-write this: use `latestRawItems` / `readLatestRawItems`
(`apps/ingest/src/bigquery/raw-items.ts`), enforced by `ingest/raw-items-access`.

## Quick Query

```bash
cd apps/ingest && npx tsx -e "
import { BigQuery } from '@google-cloud/bigquery';
const bq = new BigQuery({ projectId: 'pokemon-496719' });
const [rows] = await bq.query({ query: \`
  SELECT source, content_type, COUNT(*) as count, MAX(ingested_at) as latest
  FROM (
    SELECT * FROM pokedojo_ingest.raw_items
    QUALIFY ROW_NUMBER() OVER (
      PARTITION BY source_item_id, source, content_type
      ORDER BY ingested_at DESC, content_hash DESC, run_id DESC
    ) = 1
  )
  GROUP BY source, content_type
  ORDER BY latest DESC
\` });
console.table(rows);
"
```

## Common Queries

**All sources overview (distinct items):**
```sql
SELECT source, content_type, COUNT(*) as count, MAX(ingested_at) as latest
FROM (
  SELECT * FROM pokedojo_ingest.raw_items
  QUALIFY ROW_NUMBER() OVER (
    PARTITION BY source_item_id, source, content_type
    ORDER BY ingested_at DESC, content_hash DESC, run_id DESC
  ) = 1
)
GROUP BY source, content_type ORDER BY latest DESC
```

**Check specific source recent entries:**
```sql
SELECT source_item_id, title, category, ingested_at
FROM pokedojo_ingest.raw_items
WHERE source = 'MY_SOURCE' AND ingested_at > TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 7 DAY)
QUALIFY ROW_NUMBER() OVER (
  PARTITION BY source_item_id, source, content_type
  ORDER BY ingested_at DESC, content_hash DESC, run_id DESC
) = 1
ORDER BY ingested_at DESC LIMIT 20
```

**Verify a run landed** (intentionally raw: counts the rows this run appended, not distinct items):
```sql
SELECT run_id, COUNT(*) as rows, MIN(ingested_at) as first, MAX(ingested_at) as last
FROM pokedojo_ingest.raw_items
WHERE run_id = 'RUN_ID'
GROUP BY run_id
```

## Prerequisites

- `GOOGLE_APPLICATION_CREDENTIALS` set, OR running on a machine with default GCP credentials
- The `@google-cloud/bigquery` package (already in `apps/ingest` dependencies)
