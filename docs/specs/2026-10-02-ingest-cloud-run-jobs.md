# Move Ingest Batch Execution to Cloud Run Jobs

**Status:** Proposed (awaiting review)
**Date:** 2026-10-02

## Problem

`pokedojo-ingest` is a **Cloud Run service** (`2 vCPU / 4 Gi`, `minScale 0`, `maxScale 5`,
`timeout 300s`, request-based billing) that is the wrong primitive for a batch pipeline.
Cloud Run services bill **per instance-CPU-second while a request is in flight**; a batch
ingest pipeline spends most of its time *holding* requests, not doing useful compute.

Measured over the last 7 days (from Cloud Run request logs):

| Signal | Value |
|---|---|
| `/work` requests (Cloud Tasks units) | **44,619** |
| Sum of active request-seconds | **1,287,790 s** (~358 h) |
| Avg `/work` latency | **28.9 s** |
| Distinct instances handling `/work` | **1** (serialized) |
| `/sweep` invocations (15-min cron) | **680** |
| `/dispatch` invocations | **128** |

Units dispatched per source (last 14 days, from `ingest_runs`):

| Source | Units |
|---|---|
| **`limitless-play-decklists`** | **73,980** |
| `youtube-creators` | 11,716 |
| `rss-feeds` | 3,780 |
| `limitless-decklists` | 2,676 |
| `youtube-community` | 2,419 |
| all others | ~677 |

The cost driver is unambiguous: `limitless-play-decklists` launched ~2026-09-20 and is
responsible for the **5-6× jump in `/work` volume** (1,218 req/day on Sep 18 → 5,600-7,800
req/day after). Every unit is an HTTP request that holds a `2 vCPU / 4 Gi` instance for ~29 s.

### Why it costs money even "for minutes"

The instance is request-based (CPU allocated only while processing). Each `/work` request
bills **2 vCPU-seconds + 4 GiB-seconds** for its full duration. A single large run (10k units
× 29 s) holds that instance active for **~80 hours of billable time**, serialized through one
instance because Cloud Tasks dispatch through the same service and the queue serializes work.

## Current cost (measured basis, priced from Cloud Billing Catalog)

Rates pulled from the **Cloud Billing Catalog API** (service `152E-C115-5142`, us-central1):

| SKU | Rate |
|---|---|
| Services CPU (Request-based) | **$0.000024 / vCPU-second** |
| Services Memory (Request-based) | **$0.000003 / GiB-second** |
| Jobs CPU | **$0.000018 / vCPU-second** |
| Jobs Memory | **$0.000002 / GiB-second** |
| Services CPU (Instance-based) | **$0.000018 / vCPU-second** |
| Services Memory (Instance-based) | **$0.000002 / GiB-second** |

Free tier (request-based, per billing account/month): 180k vCPU-s, 360k GiB-s, 2M requests.

Using the measured 1,287,790 active-seconds/week on a 2 vCPU / 4 Gi instance:

| Component | Value | Cost |
|---|---|---|
| vCPU-seconds (×2) | 2,575,580 | $61.81 |
| GiB-seconds (×4) | 5,151,160 | $15.45 |
| Requests | 44,619 | $0.02 |
| **Weekly subtotal** | | **$77.29** |
| **Monthly (×4.33)** | | **~$335** |

This is the *serialized* (1-instance) lower bound — the actual bill is at least this, since
the measured latency already includes all 44k requests. **~99.8% of this is CPU+memory
instance-time, not request fees.** Monthly usage is **~62× the free tier** in both dimensions.

Before `limitless-play-decklists` (Sep 18): 1,218 `/work`/day ≈ **$7-8/wk** — i.e. the system
ran at near-free-tier levels "until a couple weeks ago," as observed.

## Decisions

| Decision | Choice | Rationale |
|---|---|---|
| Execution primitive | Move batch execution (sweep, dispatch, transform, work) from a Cloud Run **service** to **Cloud Run Jobs** (or where simpler, scale to zero + reduce unit volume) | Jobs bill **per-execution**, scale to zero, and are built for batch. A service that holds requests for 29 s each is the wrong tool. |
| Scope | Two phases: (A) reduce unit volume + instance cost with zero-architecture change, (B) migrate to Jobs | Phase A is low-risk and lands immediately; Phase B is the structural fix. Both are quantified below. |
| Work-unit execution | Phase B moves `/work` off HTTP to in-job batch segments | Removes the request-holding cost entirely. |
| Billing export | Enabled (2026-10-02): **Standard usage cost + Detailed usage cost** → `pokemon-496719:billing` | Confirms real dollars before/after. Tables populate within ~1 day of enabling. |

## Phase A — Reduce volume + right-size (no architecture change)

Lands first, low risk. Targets the `limitless-play-decklists` unit flood.

1. **Player-count floor already merged (#462)** — `minPlayers ≥ 100`. Reduces tournaments
   from 368 → ~112. Already deployed via CI.
2. **Right-size the ingest service** — drop to `1 vCPU / 2 Gi` (the work is a decklist fetch +
   parse + BQ merge + Firestore write; 2 vCPU/4 Gi is oversized). Halves the per-request
   vCPU+GiB cost: **~$37/wk → ~$160/mo**.
3. **Reduce sweep frequency** — the 15-min `/sweep` (680 calls/wk) mostly does nothing.
   Drop to **hourly** (`0 * * * *`), or gate it behind "any active run" check. Removes ~600
   cold-start invocations/wk.
4. **Cap `limitless-play-decklists` per-run volume** — `maxTournaments` is already 400; with
   the floor that's ~112 tournaments × ~100 players ≈ 11k units max/run. Consider lowering
   `maxTournaments` to the floor-filtered reality (or keep — Phase B makes it moot).

**Phase A estimated result:** monthly ingest Cloud Run cost drops from **~$323 → ~$160-180**.
No code change beyond `infra/ingest.ts` (CPU/memory, sweep schedule) + one deploy.

## Phase B — Migrate to Cloud Run Jobs (structural)

The real fix. Convert the four request-handlers into Cloud Run Jobs so billing is
**per-execution**, not per-request-holding-second.

### Target architecture

```
Cloud Scheduler (cron)                Cloud Scheduler (15-min)
        │                                       │
        ▼                                       ▼
 Cloud Run Job: dispatch/<source>     Cloud Run Job: sweep
        │                                       │
        ▼                                       │
 Cloud Tasks queue ──▶ Cloud Run Job: work-segment (batches of N units)
                                                       │
                                                       ▼
                                     Firestore run/unit state (unchanged)
```

- **`/sweep`** → `sweep` Job: runs the stale-unit sweeper, exits. No idle 2 vCPU/4 Gi.
- **`/dispatch`** → per-source `dispatch-<source>` Jobs fired by cron. Discover → enqueue →
  exit.
- **`/transform/*`** → per-transform Jobs.
- **`/work`** → the deep change. Cloud Tasks currently POST each unit to the service. In a
  Jobs model, each job *segment* processes a batch of units (e.g. 50-100) then exits. This
  removes the 44k request round-trips entirely. The dispatcher enqueues "segment" tasks
  (batch of unit IDs) instead of per-unit tasks.

### Cost projection (Phase B)

Cloud Run Jobs bill per-execution at **$0.000018 / vCPU-second** and **$0.000002 / GiB-second**
(catalog) — 25-33% cheaper per unit than request-based service, plus no request fee and no
request-holding overhead. Sized by source:

| Segment | % of /work time | Job size | Cost/wk |
|---|---|---|---|
| `limitless-play-decklists` (HTTP-only fetch+parse) | ~78% | 0.5 vCPU / 1 Gi | $11.00 |
| other sources (browser-based, need Chromium) | ~22% | 1 vCPU / 2 Gi | $6.33 |
| **Total** | | | **$17.33/wk → ~$75/mo** |

Same compute-seconds as today (1,287,790/wk), but on smaller, per-execution-billed jobs:

- **$335/mo (service, request-based) → ~$75/mo (jobs, split-sized) = 78% reduction**
- The 74k `limitless-play-decklists` units are pure HTTP — they run on tiny 0.5 vCPU / 1 Gi
  jobs; browser sources keep 2 Gi but are a small fraction of volume.
- Combined with the already-merged 100-player floor (volume → ~11k units/run), the steady-state
  lands near **~$15/mo**.

### Key files

| File | Change |
|---|---|
| `infra/ingest.ts` | Replace `cloudrunv2.Service` with `cloudrunv2.Job` for sweep/dispatch/transform; keep a minimal service (or Cloud Run Job) for work segments; point Cloud Tasks at job segments; change cron targets to jobs |
| `apps/ingest/src/main.ts` | Split entrypoints: `server` (minimal) vs `job` (run one named job) |
| `apps/ingest/src/handlers/{sweep,dispatch,work,transform}.ts` | Keep handler bodies; add a job runner that invokes the same Effect logic with a `JOB_NAME` env |
| `apps/ingest/src/services/dispatcher.ts` / `cloud-dispatcher.ts` | Enqueue **segment** tasks (batch of unit IDs) instead of per-unit tasks |
| `packages/ingest-framework/src/stale-unit-sweeper.ts` | (unchanged; already capped at 6h via #467) |

### Migration risk

- **Cloud Tasks retry semantics change** — segments must be idempotent (re-claim each unit via
  the existing `claimUnit` TTL guard). Segments are naturally idempotent because `claimUnit`
  already prevents double-processing within the 5-min lease.
- **Job timeout** — each segment must finish within the job timeout (default 600s). Batch
  size sized to stay well under (100 units × ~5-10 s = 500-1000s → use ~50/segment).
- **No request auth needed** — Jobs authenticate via the same Workload Identity.

## Deployment

- Phase A: edit `infra/ingest.ts` → PR → `Deploy Infra` runs `pulumi up`.
- Phase B: larger PR set; land behind the same `Deploy Infra` job.
- Enable **BigQuery billing export** first (Console, ~5 min) so we can verify the `~$323 →
  ~$160 → <$100` trajectory with real numbers.

## Out of scope

- Cloud Functions Gen 2 as an alternative executor (evaluate if Jobs batch model is awkward).
- Committed-use discounts / reservations (volume too low to justify).
- Other sources' unit volumes (`youtube-creators` at 11,716 is the next lever after this).

## Verification

1. Enable billing export; capture 7-day ingest cost baseline.
2. Phase A: after deploy, confirm `/work` latency drops (smaller instance) and sweep volume
   drops 4×. Expected monthly ~$160.
3. Phase B: after migration, confirm 0 `/work` HTTP requests; confirm all sources still
   complete runs (existing `pnpm ops status` + unit counts). Expected monthly <$100.