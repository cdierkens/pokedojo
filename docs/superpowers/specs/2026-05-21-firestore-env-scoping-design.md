# Design: Firestore Environment Scoping & CI E2E

**Date:** 2026-05-21
**Status:** Draft

## Problem

E2E tests were removed from CI because the Firestore emulator wouldn't work reliably. Seeding currently targets a `dev` database, but there's no clean path to promote validated data to production.

## Solution

Use the `(default)` Firestore database for all environments. Scope sensitive collections by an `environment` field. Shared data (cards, sets, glossary) has no env field. Seed always writes to dev. Promotion copies validated dev data to prod.

## Architecture

### Collection Scope Registry

Each collection in `packages/db` declares its scope:

- **shared** — No `environment` field. Read/written identically in all environments. Examples: ingest data (cards, sets, glossary, etc.).
- **scoped** — Has `environment: "dev" | "prod"` field. Reads/writes are filtered by env. Examples: `scenarios`, `user_progress`, `waitlist`.

### ScopedDb Service

An Effect Service wrapping the raw Firestore client:

- Reads `POKEDOJO_ENV` from `process.env` during Layer construction (defaults to `"dev"`)
- Wraps the `ScenarioQueries` interface — `ScenarioQueriesLive` is constructed with `ScopedDb` as a dependency
- For **scoped** collections: auto-injects `environment` on writes, auto-appends `.where("environment", "==", env)` on reads
- For **shared** collections: passes through unchanged

### Environment Variable

`POKEDOJO_ENV` — defaults to `"dev"` if missing. Production must explicitly set `POKEDOJO_ENV=prod`. This is a safety net: missing config always writes to dev, never prod.

### Seed Flow

1. Seed uses ScopedDb, which auto-injects `environment` on writes to scoped collections
2. Seed always writes to `environment: "dev"` (the default)
3. CI connects to `(default)` database, sets `POKEDOJO_ENV=dev`, seeds, runs Playwright
4. No cleanup — dev is the first deployed environment, tests validate live state
5. Seeds are idempotent — repeated CI runs are safe

### Migration

Existing data in Firestore will be wiped and re-seeded. Only one scenario exists, so this is cheap and clean.

### Promotion Flow

1. Promotion script takes a `--collections` flag (e.g., `--collections scenarios`)
2. Copies all scoped docs from `environment: "dev"` to `environment: "prod"`
3. Doc IDs are preserved (slug-based). **Overwrites** existing prod docs — promotion is the "ship it" button
4. Production reads only `environment: "prod"` data
5. No prod seeding — promotion replaces it entirely

### CI E2E Flow

1. Checkout code
2. Install dependencies
3. Decode `FIRESTORE_SERVICE_ACCOUNT_KEY_B64` secret, set `GOOGLE_APPLICATION_CREDENTIALS`
4. Connect to `(default)` Firestore (real database, no emulator)
5. Set `POKEDOJO_ENV=dev`, seed scenarios
6. Run Playwright tests against dev-scoped data
7. No cleanup step

### Local E2E Script

`scripts/e2e-local.sh` is deleted. Local dev and CI both use the real `(default)` database with `POKEDOJO_ENV=dev`.

## Data Model

### Scoped Document (scenarios)

```typescript
interface ScenarioDoc {
  gymSlug: string;
  order: number;
  definition: Record<string, unknown>;
  version: number;
  environment: "dev" | "prod";  // injected by ScopedDb
  createdAt: Date;
}
```

### Shared Document (cards, sets, etc.)

```typescript
interface CardDoc {
  id: string;
  name: string;
  // ... no environment field
}
```

## Layer Wiring

```
// apps/web: request-scoped
Layer.provide(ScopedDb.fromEnv, FirestoreClient.layer)

// apps/ingest: process-scoped
Layer.provide(ScopedDb.fromEnv, FirestoreClient.layer)

// CI: POKEDOJO_ENV=dev (default)
// Prod: POKEDOJO_ENV=prod (explicit)
```

## Files Changed

- `packages/db/src/scoped-db.ts` — New ScopedDb service and Layer
- `packages/db/src/collections.ts` — Collection scope registry (shared vs scoped)
- `packages/db/src/firestore.ts` — Minor: remove singleton, support env-aware construction
- `packages/db/src/scenarios.ts` — Rename `USERS_COLLECTION` to `WAITLIST_COLLECTION`, mark as scoped
- `packages/db/src/queries/scenarios-firestore.ts` — Refactor to use ScopedDb via Layer injection
- `apps/ingest/src/seed.ts` — Use ScopedDb (defaults to dev)
- `apps/ingest/src/promote.ts` — New promotion script with `--collections` flag
- `apps/ingest/package.json` — Add `promote` script
- `.github/workflows/ci.yml` — Add E2E job (replaces `seed-firestore` job; seeding merged into E2E)
- `scripts/e2e-local.sh` — Deleted
- `apps/web/.env` — Add `POKEDOJO_ENV=dev`
- `apps/ingest/.env` — Add `POKEDOJO_ENV=dev`

## Risks

- **Accidental prod writes:** Mitigated by `POKEDOJO_ENV` defaulting to `"dev"`. Prod must be explicit.
- **Promotion overwrites prod data:** Promotion is an explicit action. Script logs what it overwrites for visibility.
- **Firestore free tier limits:** Shared database means all envs count toward the same quota. Should be fine for this project's scale.
