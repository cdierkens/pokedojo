---
name: running-local-scripts
description: Use when you need to write, run, or debug a TypeScript script locally in this monorepo. Also load before creating any new .ts script file. Covers module resolution, working directory, and the correct run command.
---

# Running Local Scripts

## The Command

```bash
cd apps/ingest && npx tsx src/scripts/<name>.ts
```

That's it. No flags. No `--loader`. No `--import`. No `node -e`.

## Rules

1. **Write a file** — never use inline `node -e` or `npx tsx -e` for anything longer than a one-liner BQ query
2. **Put it in `apps/ingest/src/scripts/`** — module resolution depends on being inside the workspace
3. **Run with `npx tsx`** — handles ESM, TypeScript, and path aliases automatically
4. **Never run from `/tmp`** — pnpm workspace packages won't resolve outside the repo

## Why This Exists

The monorepo uses pnpm workspaces. Packages like `playwright-extra`, `@google-cloud/bigquery`, and `effect` are hoisted to `node_modules/.pnpm/` and resolve relative to workspace roots. Scripts outside the workspace tree fail with `ERR_MODULE_NOT_FOUND`.

## Quick One-Liners (exception to "write a file")

For simple BQ queries or checks that fit in one expression:

```bash
cd apps/ingest && npx tsx -e "
import { BigQuery } from '@google-cloud/bigquery';
const bq = new BigQuery({ projectId: 'pokemon-496719' });
const [rows] = await bq.query({ query: 'SELECT 1' });
console.log(rows);
"
```

This works because `-e` still runs inside the workspace context.
