# Cloud Ingest Pipeline — Design Spec

**Date:** 2025-05-23  
**Status:** Approved  
**Scope:** Deploy TCGdex card sync as a Cloud Tasks fan-out on GCP

## Goal

Run the full ~7k card sync in GCP without babysitting a laptop. Rate limiting managed by Cloud Tasks queue, not application code. Same codebase testable locally without GCP.

## Architecture

Single Docker image, `@effect/platform` HttpServer, two endpoints:

```
POST /discover  →  enumerates cards, dispatches work
POST /fetch     →  fetch + transform + load one card (atomic)
```

### Cloud Mode

1. Trigger: `gcloud run services call` or Cloud Scheduler hits `POST /discover`
2. Discover handler fetches TCGdex `/sets` → enumerates card IDs (~7k)
3. Enqueues one Cloud Task per card pointing at `POST /fetch` (concurrency 5 on enqueue)
4. Cloud Tasks queue dispatches at 5/s, max 5 concurrent
5. Each `/fetch` invocation: fetch card → transform → write Firestore → return 2xx

### Local/Test Mode

1. `POST /discover` (or direct function call) enumerates cards
2. Instead of enqueuing, calls `fetchAndLoad(cardId)` inline via `Effect.forEach` with concurrency + `Effect.either`
3. Collects errors, respects `maxErrors` threshold
4. No HTTP boundary in test — test `fetchAndLoad` as pure Effect

## Core Functions (Effect signatures)

```typescript
// Pure business logic — no HTTP, no queue
declare const discoverCards: () => Effect<ReadonlyArray<WorkUnit>, DiscoverError>

declare const fetchAndLoad: (unit: WorkUnit) => Effect<CardResult, FetchError | TransformError | LoadError | FirestorePermissionError>

// Dispatch abstraction
declare const dispatchWork: (units: ReadonlyArray<WorkUnit>) => Effect<DispatchResult, EnqueueError>
```

`dispatchWork` is the seam:
- **Cloud:** enqueues Cloud Tasks
- **Local:** calls `fetchAndLoad` inline with `Effect.either` collection

## Error Modes

| Error | Tag | HTTP Status | Cloud Tasks Retry? | Notes |
|-------|-----|-------------|-------------------|-------|
| TCGdex network/5xx on discovery | `DiscoverError` | 502 | N/A (discover is trigger) | Re-trigger manually |
| TCGdex card fetch fails | `FetchError` | 502 | Yes (backoff) | Transient |
| Bad card data shape | `TransformError` | 422 | No | Data won't change on retry |
| Firestore write transient | `LoadError` | 500 | Yes (backoff) | Transient |
| Firestore permission denied | `FirestorePermissionError` | 403 | No | Fatal — fix IAM |
| Cloud Tasks enqueue fails | `EnqueueError` | 500 | N/A | Discover returns partial |
| Invalid request body | Platform `RequestError` | 400 | No | Malformed task payload |

**Rules:**
- 2xx = done, don't retry
- 4xx = permanent failure, don't retry
- 5xx = transient, Cloud Tasks retries with exponential backoff
- No `catchAll` anywhere — every error explicitly mapped

## Cloud Tasks Queue Config

```
name: pokedojo-ingest-cards
rate_limits:
  max_dispatches_per_second: 5
  max_concurrent_dispatches: 5
retry_config:
  max_attempts: 3
  min_backoff: 10s
  max_backoff: 300s
```

## Infrastructure (Pulumi)

Split by capability:

- `infra/web.ts` — Cloud Run web services (dev/prod)
- `infra/ingest.ts` — Cloud Run ingest service, Cloud Tasks queue, ingest SA + IAM
- `infra/cicd.ts` — WIF, deploy SA, Artifact Registry
- `infra/index.ts` — wires + exports

### New resources in `infra/ingest.ts`:
- `gcp.cloudrunv2.Service` — ingest worker (hosts both endpoints)
- `gcp.cloudtasks.Queue` — rate-limited queue
- `gcp.serviceaccount.Account` — dedicated ingest SA
- IAM: ingest SA gets `roles/datastore.user` (Firestore read/write)
- IAM: ingest SA gets `roles/run.invoker` (Cloud Tasks can call the service)

## Docker

`apps/ingest/Dockerfile`:
- Multi-stage build (same pattern as web)
- `pnpm --filter @pokedojo/ingest deploy --prod`
- Entrypoint: `node --import=tsx src/server.ts`

## New Dependencies

- `@google-cloud/tasks` — Cloud Tasks client for enqueue
- No new Effect deps (all primitives already available in `@effect/platform` 0.96.1)

## File Structure

```
apps/ingest/
├── src/
│   ├── server.ts           # HttpServer + routes (entry point for cloud)
│   ├── handlers/
│   │   ├── discover.ts     # POST /discover handler
│   │   └── fetch.ts        # POST /fetch handler
│   ├── services/
│   │   ├── dispatcher.ts   # Cloud vs Local dispatch abstraction
│   │   └── card-sync.ts    # discoverCards + fetchAndLoad (pure logic)
│   ├── errors.ts           # EnqueueError (new)
│   └── sync-cards.ts       # CLI entry point (unchanged, uses local mode)
├── Dockerfile
└── package.json
```

## Testing Strategy

- **Unit tests:** `fetchAndLoad` with mocked HTTP client (Effect test layer)
- **Integration test:** Local mode end-to-end (discover → fetch inline → Firestore emulator)
- **No queue tests needed:** Cloud Tasks behavior is infrastructure, not application logic

## Trigger

- **Manual:** `gcloud run services call pokedojo-ingest --data '{}'` or `curl POST /discover`
- **Later:** Cloud Scheduler for weekly full sync
