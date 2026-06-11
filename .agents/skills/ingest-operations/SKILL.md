---
name: ingest-operations
description: Use when checking ingest health, diagnosing source failures, triaging stuck runs, or any operational pipeline task. Triggers on "check status", "what's failing", "pipeline health", "stuck runs", "why is SOURCE failing", "what's happening with SOURCE", "SOURCE seems off/stale/broken", or "something's wrong with ingest".
---

# Ingest Operations

## First Response: Always Run Health Check

Before writing ANY query script or investigating manually:

```bash
pnpm ops status
```

This shows per-source health (healthy/failing/stale/running), last run times, duration, and item counts.

For JSON output (useful for programmatic analysis):

```bash
pnpm ops status --json
```

If it fails with auth errors:

```bash
gcloud auth application-default login --project pokemon-496719
```

## Triage Decision Tree

| Health output | Next step |
|---|---|
| Source shows **stale** | Check Cloud Scheduler in GCP console, load `reading-cloud-logs` skill |
| Source shows **failing** | Run `pnpm ops status --json`, inspect `errors` array and `itemsFailed` count |
| Source shows **running** for >1h | Likely stuck — load `clearing-stuck-runs` skill |
| High `itemsFailed` count | Load `reading-cloud-logs` to inspect unit-level errors |

## Common Misdirections

| User says | Correct response |
|-----------|-----------------|
| "write me a health check script" | **Don't write one.** `pnpm ops status` already exists. |
| "check if SOURCE ran today" | Run `pnpm ops status` first. If more detail needed, load `reading-firestore-data`. |
| "look at what's happening with SOURCE" | Run `pnpm ops status --json`, inspect that source's entry. |

## Extending the Ops CLI

The ops CLI lives at `scripts/cli.ts` (root) with commands in `scripts/commands/`.

To add a NEW operational command:

1. Create `scripts/commands/<name>.ts` — use `status.ts` as template
2. Register in `scripts/cli.ts` via `Command.withSubcommands([...])`
3. Use `@effect/cli` for arg parsing, Effect for logic
4. Provide layers from `scripts/lib/firestore.ts`
5. **Never create one-off scripts in `apps/ingest/src/scripts/` for recurring operations**

## When to Write Ad-hoc Scripts

Only when the ops CLI doesn't cover your investigation AND:
- It's a one-time deep-dive (not a recurring check)
- You need custom queries beyond what `getStatusSummary` provides

If you DO write a script:
- Load `running-local-scripts` skill first
- Place in `apps/ingest/src/scripts/`
- Use Effect pattern (not raw async/await)
- Consider: should this become an ops CLI command instead?

## Architecture

```
scripts/cli.ts                          ← Entry point: `pnpm ops`
scripts/commands/status.ts              ← `pnpm ops status`
scripts/lib/firestore.ts                ← Shared RunStore + SourceMutex layers
packages/ingest-framework/src/status.ts ← getStatusSummary (business logic)
```

The ops CLI depends on `@pokedojo/ingest-framework` (for domain logic) and `@pokedojo/db` (for Firestore client).
