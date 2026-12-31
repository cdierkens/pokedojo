# Infrastructure & Deployment

## Overview

PokeDojo runs on GCP (project: `pokemon-496719`, region: `us-central1`). Infrastructure is managed by Pulumi (TypeScript) with state stored in a GCS bucket.

## Pulumi

- **Stack:** `dev`
- **Project:** `pokedojo-infra`
- **State backend:** `gs://pokedojo-pulumi-state-pokemon-496719`
- **Encryption:** Passphrase-based (stored as `PULUMI_CONFIG_PASSPHRASE` repo secret)
- **Local env:** load `PULUMI_CONFIG_PASSPHRASE` from 1Password or your secret store; never write its value in the repo or docs.

### Running locally

```bash
cd infra
pulumi login gs://pokedojo-pulumi-state-pokemon-496719
pulumi up --stack dev
```

### Resources (38 total)

| Module | Resources |
|--------|-----------|
| `index.ts` | Firestore database, waitlist index |
| `cicd.ts` | Deploy SA, Artifact Registry, WIF pool/provider, IAM bindings |
| `web.ts` | Cloud Run services (dev, prod) |
| `ingest.ts` | Cloud Run ingest service, Cloud Tasks queue, BigQuery dataset/table, Firestore indexes, Cloud Scheduler |

## CI/CD Deployment

### Workflow: `deploy-infra.yml`

**Triggers:**
- Push to `main` affecting `infra/**`
- Manual `workflow_dispatch`

**How it works:**
1. Authenticates via Workload Identity Federation (OIDC — no service account keys)
2. Installs Pulumi CLI via curl
3. Logs into GCS backend
4. Runs `pulumi up --yes --stack dev`

**Required GitHub config:**
| Type | Name | Value |
|------|------|-------|
| Variable | `WIF_PROVIDER` | `projects/966329529427/locations/global/workloadIdentityPools/github/providers/github-actions` |
| Variable | `WIF_SERVICE_ACCOUNT` | `github-deploy@pokemon-496719.iam.gserviceaccount.com` |
| Secret | `PULUMI_CONFIG_PASSPHRASE` | (passphrase for Pulumi stack encryption) |

### Deploy Service Account

`github-deploy@pokemon-496719.iam.gserviceaccount.com`

**Project-level IAM roles:**
- `roles/run.admin` — Cloud Run deployments
- `roles/artifactregistry.writer` — Push Docker images
- `roles/iam.serviceAccountUser` — Act as itself
- `roles/cloudscheduler.admin` — Manage Cloud Scheduler
- `roles/cloudtasks.admin` — Manage Cloud Tasks
- `roles/bigquery.admin` — Manage BigQuery datasets/tables
- `roles/datastore.owner` — Manage Firestore
- `roles/iam.serviceAccountAdmin` — Manage service accounts
- `roles/resourcemanager.projectIamAdmin` — Set IAM policies

**Bucket-level:**
- `roles/storage.objectAdmin` on `pokedojo-pulumi-state-pokemon-496719`

## Cloud Scheduler

| Job | Schedule | Target | Purpose |
|-----|----------|--------|---------|
| `pokedojo-card-sync-daily` | `0 8 * * *` (8am UTC) | `POST /dispatch` on ingest service | Daily TCGdex card sync with ETag-based short-circuit |

Authenticates to Cloud Run via OIDC token using the `ingest-worker` SA.

## Ingest Service

- **URL:** `https://pokedojo-ingest-jrkqqru7iq-uc.a.run.app`
- **SA:** `ingest-worker@pokemon-496719.iam.gserviceaccount.com`
- **Routes:** `/dispatch` (fan-out), `/work` (per-unit processing)
- **Concurrency:** Rate-limited by Cloud Tasks queue (`pokedojo-ingest-cards`: 5 dispatches/sec, 5 concurrent)

### Flow

```
Cloud Scheduler (daily)
  → POST /dispatch { source: "tcgdex", params: {} }
    → Discover sets (ETag check — 304 = no work)
    → Enqueue per-set tasks to Cloud Tasks
      → POST /work { source, runId, unit }
        → Fetch cards → BigQuery streaming insert
        → Update run status in Firestore
```

## Firestore Security Rules

`firestore.rules` (repo root) deny all client access; the web server and
ingest use the Admin SDK, which bypasses rules. Rules are deployed by Pulumi
(`infra/auth.ts`: `gcp.firebaserules.Ruleset` + `Release` named
`cloud.firestore`) on push to `main`. The release was created by an early
manual `firebase deploy` and imported into the `dev` stack state once with
`pulumi import gcp:firebaserules/release:Release firestore-rules-release
projects/pokemon-496719/releases/cloud.firestore`. Tests: `pnpm test:emulator`
(`apps/web/tests/emulator/firestore-rules.test.ts`).

## Web Services

- **Dev:** Cloud Run `pokedojo-web-dev`
- **Prod:** Cloud Run `pokedojo-web-prod`
- **Images:** Stored in Artifact Registry (`us-central1-docker.pkg.dev/pokemon-496719/pokedojo`)
