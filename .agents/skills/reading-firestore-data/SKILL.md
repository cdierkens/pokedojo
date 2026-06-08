---
name: reading-firestore-data
description: Use when checking run status, watermarks, active runs, or any Firestore state for the ingest pipeline.
---

# Reading Firestore Data

## Collection Structure

- `ingest_runs/{runId}` — Run documents (status, source, watermark, timestamps)
- `ingest_runs/{runId}/units/{unitId}` — Work unit results (status, error, output)

## Quick Query Script

Write to `apps/ingest/src/scripts/read-firestore.ts`:

```typescript
/* eslint-disable no-console */
import { getDb } from "@pokedojo/db";

const db = getDb();

// Active/stuck runs
const runs = await db.collection("ingest_runs")
  .where("status", "in", ["dispatching", "dispatched", "running"])
  .get();

for (const doc of runs.docs) {
  const d = doc.data();
  console.log(`${doc.id} | ${d.source} | ${d.status} | started: ${d.startedAt?.toDate?.()}`);
}
```

Run: `cd apps/ingest && npx tsx src/scripts/read-firestore.ts`

## Common Queries

**All active runs:**
```typescript
db.collection("ingest_runs").where("status", "in", ["dispatching", "dispatched", "running"]).get()
```

**Recent completed runs for a source:**
```typescript
db.collection("ingest_runs")
  .where("source", "==", "pokebeach-articles")
  .where("status", "==", "completed")
  .orderBy("completedAt", "desc")
  .limit(5)
  .get()
```

**Check watermark for a source:**
```typescript
db.collection("ingest_runs")
  .where("source", "==", "SOURCE_NAME")
  .where("status", "==", "completed")
  .orderBy("completedAt", "desc")
  .limit(1)
  .get()
// watermark is in doc.data().watermark
```

## Prerequisites

- `GOOGLE_APPLICATION_CREDENTIALS` or default GCP credentials
- `@pokedojo/db` package (workspace dependency)
