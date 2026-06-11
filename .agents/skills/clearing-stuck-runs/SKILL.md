---
name: clearing-stuck-runs
description: Use when an ingest run is stuck in dispatching/dispatched/running and needs manual intervention.
---

# Clearing Stuck Runs

## Before You Start

Run `pnpm ops status` first to confirm which sources are stuck (shows "running" with old timestamps or "stale").

## When to Use

A run is "stuck" when:
- Status is `dispatching` or `dispatched` for > 10 minutes
- Status is `running` but all units are complete/failed
- A new run can't start because the source mutex sees an active run

## Script

Write to `apps/ingest/src/scripts/clear-stuck-run.ts`:

```typescript
/* eslint-disable no-console */
import { getDb } from "@pokedojo/db";

const runId = process.argv[2];
if (!runId) { console.error("Usage: npx tsx src/scripts/clear-stuck-run.ts <runId>"); process.exit(1); }

const db = getDb();
const ref = db.collection("ingest_runs").doc(runId);
const doc = await ref.get();

if (!doc.exists) { console.error(`Run ${runId} not found`); process.exit(1); }

const data = doc.data()!;
console.log(`Current: ${data.source} | ${data.status} | started: ${data.startedAt?.toDate?.()}`);

await ref.update({ status: "failed", completedAt: new Date(), error: "Manually cleared — stuck run" });
console.log(`✅ Marked ${runId} as failed`);
```

Run: `cd apps/ingest && npx tsx src/scripts/clear-stuck-run.ts <runId>`

## Finding Stuck Runs

Use the `reading-firestore-data` skill to list active runs first:
```typescript
db.collection("ingest_runs").where("status", "in", ["dispatching", "dispatched", "running"]).get()
```

## Rules

- **Never delete** run documents — always mark as `failed` with an explanation
- **Always log** what you cleared and why
- If the same source keeps getting stuck, that's a bug — file a ticket
