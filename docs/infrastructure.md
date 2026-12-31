# Infrastructure & Deployment

## Overview

PokeDojo runs on GCP (project: `pokemon-496719`, region: `us-central1`). Infrastructure is managed by Pulumi (TypeScript) with state stored in a GCS bucket.

## Pulumi

- **Stack:** `dev`
- **Project:** `pokedojo-infra`
- **State backend:** `gs://pokedojo-pulumi-state-pokemon-496719`
- **Encryption:** Passphrase-based (stored as `PULUMI_CONFIG_PASSPHRASE` repo secret)
- **Local env:** load `PULUMI_CONFIG_PASSPHRASE` from 1Password or your secret store; never write its value in the repo or docs.

On 2026-12-31 the Pulumi stack passphrase and the four provider credentials protected by it (YouTube API key, Google OAuth client secret, MailerSend API token, newsletter unsubscribe HMAC secret) were rotated and redeployed via PR #639. The old passphrase no longer decrypts the current stack and remains only in git history; old YouTube, MailerSend, and Google OAuth credentials were revoked.

### Running locally

Preview from a branch is read-only. Apply changes through a normal merge to `main`: the main push CI `deploy-infra` job runs `pulumi up --yes --stack dev`. Never run `pulumi up` from a feature branch, and do not dispatch main before the branch containing the Pulumi change is merged, because old main Pulumi code can delete newly added resources.

The combined WIF/runtime/CI Firestore rollout lands in three sequential main merges/applies:

- **Phase A (prep):** deploy SA IAM `workloadIdentityPoolAdmin` and `roleAdmin` bindings; `web-runtime` SA and its project roles plus new embeddings bucket binding (old deploy-SA bucket binding and Cloud Run services stay in place); `github-ci-firestore` SA with `roles/datastore.user` and stack output. Rotate the CI Firestore key after Phase A applies and IAM propagates.
- **Phase B (WIF and custom role):** WIF mappings/condition update and `pokedojoWebSession` custom role/binding. Keep Cloud Run services on `github-deploy`.
- **Phase C (web cutover):** switch both web Cloud Run services to `web-runtime` and remove the old deploy-SA bucket binding after Phase B checks and custom-role propagation.

While the release freeze is active, ruleset `30985572` has `bypass_actors: []` (`current_user_can_bypass: never`) and the `release.yml` workflow is disabled (`disabled_manually`) so no `v*` tags can be pushed and pre-patch Release runs cannot be rerun. The exact bypass clear/restore commands and the throwaway-tag test sequence are in `docs/agents/release.md`: run positive and branch-only negative checks while bypass is empty and the workflow disabled, restore the `RepositoryRole` 5 bypass for the throwaway-tag check, then re-enable the workflow only after the tag check passes and the freeze is lifted.

Run a read-only `pulumi preview --stack dev` from each phase branch before its merge; stop on any resource outside that phase's expected scope. Do not merge all phases as one apply.

**Break-glass recovery:** if the restricted WIF condition denies main CI after the WIF restriction is live, reinstate the release freeze first: clear ruleset `bypass_actors`, verify `current_user_can_bypass: never`, disable `.github/workflows/release.yml` with `gh workflow disable release.yml --repo cdierkens/pokedojo`, and check `gh run list --workflow=release.yml` shows no new Release run after recovery starts. Then merge a revert of the WIF provider change to `main` (PR merge does not require WIF), and from a clean `main` checkout in a `doctor.sh`-passing operator shell with the pokedojo profile run `cd infra && pulumi login gs://pokedojo-pulumi-state-pokemon-496719 && pulumi up --yes --stack dev` using operator credentials. Keep the freeze and both controls until an environment-claim-aware WIF condition is applied and its boundary tests pass and normal main CI auth is green; detailed commands are in `docs/agents/release.md`. Do not mutate WIF or IAM through gcloud.

```bash
cd infra
pulumi login gs://pokedojo-pulumi-state-pokemon-496719
pulumi preview --stack dev
```

### Resources

The resource count is authoritative in Pulumi state (`pulumi stack --show-urns`); do not keep a hard-coded total in docs.

| Module | Resources |
|--------|-----------|
| `index.ts` | Firestore database and indexes, stack wiring and outputs |
| `cicd.ts` | Artifact Registry, deploy SA, web runtime SA, CI Firestore SA, custom session-cookie role, WIF pool/provider, IAM bindings |
| `web.ts` | Cloud Run services (dev, prod), embeddings bucket read binding for the web runtime SA |
| `ingest.ts` | Cloud Run ingest service, Cloud Tasks queues, BigQuery dataset/table, Firestore indexes, Cloud Scheduler |
| `auth.ts`, `analytics.ts`, `billing.ts`, `cdn.ts`, `ingest-monitoring.ts` | Identity Platform/Firebase rules, analytics dataset, billing export/budget, card image CDN, ingest monitoring |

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
| Secret | `FIRESTORE_SERVICE_ACCOUNT_KEY_B64` | base64 service-account JSON key for `github-ci-firestore@pokemon-496719.iam.gserviceaccount.com` |

Manual `deploy-infra.yml` dispatch only runs on `refs/heads/main`.

### WIF condition

The WIF provider maps `google.subject`, `attribute.repository`, `attribute.ref`, `attribute.ref_type`, `attribute.event_name`, and `attribute.environment`. It accepts only repository `cdierkens/pokedojo` with: `push` on `refs/heads/main`; `push` on a `refs/tags/v*` tag with `environment == "production"`; or `workflow_dispatch` from `refs/heads/main`. PR refs, non-main branches, non-`v` tags, and legacy tag workflows without the production environment claim fail token exchange.

### Deploy Service Account

`github-deploy@pokemon-496719.iam.gserviceaccount.com` (Pulumi and CI deploy identity, not the web runtime identity)

**Project-level IAM roles:**
- `roles/run.admin` — Cloud Run deployments
- `roles/artifactregistry.writer` — Push Docker images
- `roles/artifactregistry.admin` — Artifact Registry cleanup policy management
- `roles/iam.serviceAccountUser` — Act as itself and as runtime service accounts
- `roles/iam.serviceAccountAdmin` — Manage service accounts
- `roles/iam.workloadIdentityPoolAdmin` — Manage the GitHub WIF provider
- `roles/iam.roleAdmin` — Manage the custom web session-cookie role
- `roles/cloudscheduler.admin` — Manage Cloud Scheduler
- `roles/cloudtasks.admin` — Manage Cloud Tasks
- `roles/bigquery.admin` — Manage BigQuery datasets/tables
- `roles/datastore.owner` — Manage Firestore
- `roles/firebaseauth.admin` — Manage Identity Platform configuration
- `roles/firebaserules.admin` — Publish Firestore rules
- `roles/logging.admin` — Manage log-based metrics
- `roles/monitoring.admin` — Manage monitoring dashboards and alerts
- `roles/serviceusage.serviceUsageConsumer` — Enable required services
- `roles/resourcemanager.projectIamAdmin` — Set project IAM policies
- `roles/storage.admin` — Manage GCS bucket configuration

**Bucket-level:**
- `roles/storage.objectAdmin` on `pokedojo-pulumi-state-pokemon-496719`

**Act-as permissions:** the project-level `roles/iam.serviceAccountUser` binding on `github-deploy` covers acting as itself and as runtime service accounts (`ingest-worker`, `web-runtime`) for Cloud Run deploys. The new per-SA `web-runtime` binding was removed to avoid duplicating it; the pre-existing `deploy-sa-actas-ingest` binding is unchanged.

Residual risk: this deploy identity remains broad because Pulumi manages project IAM and multiple services; splitting Pulumi deploy from CI deploy is a separate follow-up.

### Web Runtime Service Account

`web-runtime@pokemon-496719.iam.gserviceaccount.com` is the runtime identity for both `pokedojo-web-dev` and `pokedojo-web-prod` after Phase C, replacing `github-deploy` as the web runtime SA.

- `roles/datastore.user` — Firestore Admin SDK reads and writes
- `roles/aiplatform.user` — Card Search Gemini parser and Vertex embeddings
- `roles/cloudtrace.agent` — Cloud Run Cloud Trace export
- `roles/storage.objectViewer` on the card embeddings bucket
- Custom project role `projects/pokemon-496719/roles/pokedojoWebSession` with only `firebaseauth.users.createSession` — Firebase session-cookie creation

It has no IAM admin, Cloud Run admin, Artifact Registry, BigQuery admin, or Pulumi state access.

### CI Firestore Service Account and key rotation

`github-ci-firestore@pokemon-496719.iam.gserviceaccount.com` is Pulumi-managed with only `roles/datastore.user`. Its base64 JSON key is stored in GitHub secret `FIRESTORE_SERVICE_ACCOUNT_KEY_B64`; current consumers are `.github/workflows/scheduled-checks.yml` `set-catalog-check` and `.github/workflows/main.yml` `e2e-test`. Re-check consumers before rotating.

Rotation procedure (run after Phase A applies and IAM propagates, before Phase B; operator shell with pokedojo profile, never print secret material):

1. Precondition before any overwrite: the old key owner email and key id must already be recorded in the operator secret store and docs. If not, identify them read-only from the existing operator secret store (`client_email` and `private_key_id`) or enumerate user-managed keys across project service accounts:
   `gcloud iam service-accounts list --project pokemon-496719 --format='value(email)' | while read -r sa; do gcloud iam service-accounts keys list --iam-account="$sa" --project pokemon-496719 --managed-by=user --format='csv(name.basename(),validAfterTime)[no-heading]' | sed "s|^|$sa,|"; done`
   Treat the enumeration as candidates only and proceed only when there is a single unambiguous old owner/key; record old owner email and old key id. Confirm whether the current `FIRESTORE_SERVICE_ACCOUNT_KEY_B64` value or old key JSON is already stored in the operator secret store; GitHub secrets cannot be read back, so do not plan to copy the value from GitHub. If no previous secret value was preserved, rollback is creating a replacement key on the recorded old owner. Stop if the old owner/key id cannot be established.
2. Create a new key for `github-ci-firestore@pokemon-496719.iam.gserviceaccount.com`, base64-encode it, and set `FIRESTORE_SERVICE_ACCOUNT_KEY_B64` in GitHub secrets without printing the value.
3. Run `gh workflow run main.yml -f deploy_target=none` on `main` and confirm `e2e-test` passes. Catalog drift is checked by the scheduled `scheduled-checks.yml` `set-catalog-check` job or locally with `pnpm ops set-catalog --check`.
4. Delete the old key on the old owner (`gcloud iam service-accounts keys delete <old-key-id> --iam-account=<old-sa-email> --project pokemon-496719`) and confirm `gcloud iam service-accounts keys list --iam-account=<old-sa-email> --project pokemon-496719 --managed-by=user` no longer lists it. Verify no other user-managed keys remain active on the old owner (or candidate owner). Record old and new owner emails/key ids here.
5. Review legacy GitHub secret material: confirm no workflow consumes `FIRESTORE_SERVICE_ACCOUNT_KEY` (only `_B64` is consumed today), then delete the legacy secret with `gh secret delete FIRESTORE_SERVICE_ACCOUNT_KEY --repo cdierkens/pokedojo` and confirm `gh secret list` shows only intended secrets.
6. If the manual CI run fails, restore the preserved previous secret value and keep the old key active; if no previous value was preserved, create a replacement key on the old owner and update the secret; stop and diagnose either way.

Rotation record (2026-12-31): after Phase A applied, created new key `40f510620ddbeb350de9517c0ed2870adf504e2b` for `github-ci-firestore@pokemon-496719.iam.gserviceaccount.com`, updated `FIRESTORE_SERVICE_ACCOUNT_KEY_B64`, and verified `ci.yml` manual run `53018828269` passed `set-catalog-check` and E2E. Deleted old keys `95d832f7fe13d59eb675469d15dcc4ca807049ab`, `d6d4104437d3d5dcbd10dd6b101d1d7207e8dacc`, and `98680cc5bea957e1869f25f68c9b5196198689f9` on old owner `ci-runner@pokemon-496719.iam.gserviceaccount.com`; confirmed no user-managed keys remain on the old owner. Deleted legacy GitHub secret `FIRESTORE_SERVICE_ACCOUNT_KEY` after confirming no workflow consumes it.

Follow-up: replace this long-lived key with WIF and delete the secret after #631 settles the workflow layout.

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

- **Dev:** Cloud Run `pokedojo-web-dev`, runtime SA `web-runtime@pokemon-496719.iam.gserviceaccount.com`
- **Prod:** Cloud Run `pokedojo-web-prod`, runtime SA `web-runtime@pokemon-496719.iam.gserviceaccount.com`
- **Images:** Stored in Artifact Registry (`us-central1-docker.pkg.dev/pokemon-496719/pokedojo`)

## Release and rollback coupling

Release workflow gating, tag/environment recovery, freeze commands, and break-glass operator recovery live in `docs/agents/release.md`. The `v0.22.1` release on 2026-12-31 was a freeze breach: it was pushed after the tag ruleset and production environment were created but before the environment gate or restricted WIF existed, and deployed `pokedojo-web-prod` without approval. After the breach the ruleset admin bypass was cleared and the Release workflow was disabled to enforce the freeze. Transition: run restricted WIF positive checks and the branch-only negative workflow first while bypass is empty and the workflow is disabled; then restore the RepositoryRole 5 admin bypass and run the documented throwaway-tag negative test; delete the tag and branch; after the tag check passes and the freeze is lifted, re-enable the Release workflow and keep the admin bypass restored for the approval-gated release. Never revert the release workflow alone while WIF requires `environment: production`; reverting the WIF condition requires reinstating the freeze controls immediately (clear bypass, disable workflow, verify no new Release run) until an environment-claim-aware WIF condition is restored and its negative tests pass.
