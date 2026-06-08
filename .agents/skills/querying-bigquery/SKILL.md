---
name: querying-bigquery
description: Use when you need to check what data exists in BigQuery, verify ingest results, or run ad-hoc queries against production data.
---

# Querying BigQuery

## Connection

- **Project:** `pokemon-496719`
- **Dataset:** `pokedojo_ingest`
- **Table:** `raw_items`

## Quick Query

```bash
cd apps/ingest && npx tsx -e "
import { BigQuery } from '@google-cloud/bigquery';
const bq = new BigQuery({ projectId: 'pokemon-496719' });
const [rows] = await bq.query({ query: \`
  SELECT source, content_type, COUNT(*) as count, MAX(ingested_at) as latest
  FROM pokedojo_ingest.raw_items
  GROUP BY source, content_type
  ORDER BY latest DESC
\` });
console.table(rows);
"
```

## Common Queries

**All sources overview:**
```sql
SELECT source, content_type, COUNT(*) as count, MAX(ingested_at) as latest
FROM pokedojo_ingest.raw_items
GROUP BY source, content_type ORDER BY latest DESC
```

**Check specific source recent entries:**
```sql
SELECT source_item_id, title, category, ingested_at
FROM pokedojo_ingest.raw_items
WHERE source = 'MY_SOURCE' AND ingested_at > TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL 7 DAY)
ORDER BY ingested_at DESC LIMIT 20
```

**Verify a run landed:**
```sql
SELECT run_id, COUNT(*) as rows, MIN(ingested_at) as first, MAX(ingested_at) as last
FROM pokedojo_ingest.raw_items
WHERE run_id = 'RUN_ID'
GROUP BY run_id
```

## Prerequisites

- `GOOGLE_APPLICATION_CREDENTIALS` set, OR running on a machine with default GCP credentials
- The `@google-cloud/bigquery` package (already in `apps/ingest` dependencies)
