---
name: reading-firestore-data
description: Use when checking whether a specific source ran today, last run time, watermarks, active runs, or reading Firestore ingest state directly. For broad health overview use ingest-operations first.
---

# Reading Firestore Data

## Before You Start

For pipeline health overview, run `pnpm ops status` first (load `ingest-operations` skill).
Only use raw Firestore queries for investigations the ops CLI doesn't cover.

## Script Conventions

All scripts live in `apps/ingest/src/scripts/` and run with:

```bash
cd apps/ingest && npx tsx src/scripts/<script-name>.ts
```

Scripts MUST use `Effect.gen` + `FirestoreClientLive` layer (NOT raw `getDb()`).
Pattern: `async function main()` with `.then(() => process.exit(0))` is the legacy pattern.
New scripts use `Effect.runPromise(program.pipe(Effect.provide(...))).then(...)`.

## Pre-built Health Check

**Check all ingest run health (active, recent, watermarks):**
```bash
cd apps/ingest && npx tsx src/scripts/check-run-health.ts
```

This is the FIRST thing to run when diagnosing pipeline issues.

## Collection Structure

- `ingest_runs/{runId}` — Run documents (status, source, watermark, timestamps)
- `ingest_runs/{runId}/units/{unitId}` — Work unit results (status, error, output)

## Effect Pattern for Firestore Scripts

```typescript
import { Effect, Layer, Logger, LogLevel } from "effect";
import { FirestoreClient, FirestoreClientLive } from "../firestore-client.js";

const program = Effect.gen(function* () {
  const { db } = yield* FirestoreClient;
  const snap = yield* Effect.tryPromise({
    try: () => db.collection("ingest_runs").where("status", "==", "running").get(),
    catch: (e) => new Error(`Firestore query failed: ${String(e)}`),
  });
  // ... process results
});

Effect.runPromise(
  program.pipe(
    Effect.provide(FirestoreClientLive),
    Effect.provide(Logger.pretty),
    Logger.withMinimumLogLevel(LogLevel.Info),
  ),
).then(
  () => process.exit(0),
  (err) => { process.stderr.write(`❌ ${String(err)}\n`); process.exit(1); },
);
```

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

- `GOOGLE_APPLICATION_CREDENTIALS` or default GCP credentials (re-auth with `gcloud auth application-default login --project pokemon-496719`)
- `@pokedojo/db` package (workspace dependency)
