---
title: Production release and deploy protection
status: active
date: 2026-12-31
---

# Production release and deploy protection

## Source

- Ticket: [#605 Production follow-ups: release tag ruleset, production environment protection, and deploy credential scoping](https://github.com/cdierkens/pokedojo/issues/605)
- Plan: `docs/plans/2026-12-30-release-deploy-protection.md` (status: active; approved by Chris on 2026-12-31)
- Plan challenge: `docs/reports/challenge-artifact-plan-2026-12-30-release-deploy-protection-round-8.report.json` (pass, confidence 86, no findings, no missing audits)
- Revision: 2026-12-31 review remediation approved by Chris: break-glass WIF recovery; Slice 3+4 combined at plan scope and landed in three sequential main applies (Phase A prep, key rotation after Phase A, Phase B WIF/custom role, Phase C web cutover); behavior-neutral actionlint cleanup in `ci.yml`/`deploy-infra.yml`; remove stale hard-coded resource count in favor of Pulumi state.
- Glossary and ADRs: no new term or ADR. `docs/agents/release.md` is the current release contract; `.agents/skills/infrastructure-changes/SKILL.md` requires all GCP IAM/resource changes through Pulumi and allows read-only gcloud. Existing auth identity is documented in `docs/adr/0008-server-verified-identity-and-workspace-writes.md`.

## Change summary

Mechanically implement the approved plan: Slices 1 and 2, combined Slice 3+4 in three sequential main applies, and Slice 5. No new product or behavior decisions.

1. Apply live GitHub release settings first: active `v*` tag ruleset with admin-only bypass, and protected `production` environment with reviewer `cdierkens`, `can_admins_bypass: false`, `prevent_self_review: false`, and custom deployment tag policy `v*`.
2. Add a release tag/ancestry guard script and wire it into `release.yml` before WIF auth; add `environment: production` to `deploy-web`; add `refs/heads/main` guards to manual deploy jobs; make `scripts/release.sh` refuse stale, dirty, or non-main checkouts and reject existing tags.
3. Change `infra/cicd.ts`, `infra/web.ts`, and `infra/index.ts` as a combined Slice 3+4 rollout landed in three sequential main applies: Phase A grants deploy SA `roles/iam.workloadIdentityPoolAdmin` and `roles/iam.roleAdmin`, creates the web runtime SA with its project roles and a new bucket binding while keeping the old deploy-SA binding and services, and creates the CI Firestore SA with `roles/datastore.user` plus output; rotate the Firestore key after Phase A; Phase B creates and binds custom role `pokedojoWebSession` and tightens the WIF provider claims/condition; Phase C switches both web Cloud Run services to the web runtime SA and removes the old deploy-SA bucket binding.
4. Add an explicit operator-credential break-glass recovery path for a WIF condition that denies main CI, and run the documented post-merge WIF positive/negative checks plus one real approval-gated release, then update docs with observed state.

Hard-to-reverse pieces: rotating the CI Firestore key, tightening WIF, switching runtime service accounts, applying the live GitHub ruleset/environment. Apply and rollback order is specified below.

Non-goals: #604's main-defined `workflow_run` release gate, fork-safe PR CI (#631), replacing the Firestore key with WIF, splitting the Pulumi deploy SA from the CI deploy SA, production ingest/infra deploys.

## Code touchpoints

### 1. New `scripts/release-guard.sh`

Create a bash script with `set -euo pipefail` and executable mode (755) accepting exactly two positional arguments: `<tag> <sha>`.

Behavior:

- If argument count is not 2 or either is empty, write usage to stderr and exit 2.
- Require tag to match exactly `^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$`. On failure write an error naming the required `vX.Y.Z` format to stderr and exit 1.
- Fetch `origin main` fail-closed into `refs/remotes/origin/main` first: `git fetch --no-tags origin main:refs/remotes/origin/main`. Any failure writes an error naming the failed fetch to stderr and exits 1. Never continue without a resolved `refs/remotes/origin/main`.
- Resolve the commit with `git rev-parse --verify "${sha}^{commit}"` after the fetch, so a commit newly advanced on remote main is available; failure writes an error and exits 1.
- Run `git merge-base --is-ancestor "$resolved_sha" refs/remotes/origin/main`. A nonzero result writes an error containing `not an ancestor of origin/main` to stderr and exits 1. Any unexpected git failure also exits nonzero.
- On success print a single confirmation line such as `Release tag <tag> points at <short-sha> on origin/main.` and exit 0.
- The script must not create, push, or delete any tag.

### 2. `.github/workflows/release.yml`

- Gate: do not merge this workflow change until the Slice 1 tag ruleset and protected `production` environment (reviewer plus exact `v*` tag policy) are created and verified through `gh api`; stop and escalate if settings cannot be created or verified.
- In `deploy-web`, add `environment: production` before `runs-on`.
- In `deploy-web.steps`, change the checkout step to `uses: actions/checkout@v6` with `with: fetch-depth: 0`.
- Add a step before `google-github-actions/auth@v2`, named `Verify release tag and main ancestry`:
  - env `TAG_NAME: ${{ github.ref_name }}` and `TAG_SHA: ${{ github.sha }}`
  - run `bash scripts/release-guard.sh "$TAG_NAME" "$TAG_SHA"`
- Keep the existing typecheck, lint, unit-test, build, push, and Cloud Run update steps unchanged.
- The guard step must be ordered before the auth step.

### 3. `.github/workflows/ci.yml`

- In `deploy-infra`, `deploy-web`, and `deploy-ingest`, wrap the existing `if:` expression with `github.ref == 'refs/heads/main' && (...)`. This skips all three deploy jobs for non-main `workflow_dispatch` refs before any auth step.
- Remove the dead `for job in deploy-infra deploy-web deploy-ingest` loop from the `success` job and quote `"$GITHUB_PATH"` in the Pulumi install step. Both are behavior-neutral actionlint cleanups approved with this spec revision; do not change `detect-changes`, other check jobs, triggers, or the `success` job's actual failure gate.

### 4. `.github/workflows/deploy-infra.yml`

- Add `if: github.ref == 'refs/heads/main'` to the `pulumi-up` job. Quote `"$GITHUB_PATH"` in the Pulumi install step (behavior-neutral actionlint cleanup); keep the rest unchanged.

### 5. `scripts/release.sh`

Replace the current unconditional tag/push flow with this behavior, preserving usage `pnpm release [patch|minor|major|vX.Y.Z]` with default `patch` only when no argument is supplied:

0. Require at most one argument and reject an empty argument with exit 1 and usage; do not ignore extra arguments or treat an empty argument as omitted.
1. Require current branch `main`: `git symbolic-ref --short HEAD` must equal `main`. Otherwise print an error to stderr mentioning `main` and exit 1.
2. Require a clean working tree: `git status --porcelain` must be empty. Otherwise print an error mentioning a clean working tree and exit 1.
3. Run `git fetch origin main --tags --prune`. Any failure prints an error and exits 1.
4. Resolve `ORIGIN_MAIN_SHA=$(git rev-parse origin/main)` and `HEAD_SHA=$(git rev-parse HEAD)`. Require they are equal. If not, print an error naming `origin/main` and the two SHAs or the mismatch, and exit 1.
5. Compute the tag:
   - If argument matches `^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$`, use it.
   - Otherwise require argument in `patch|minor|major` (default `patch` only when omitted); empty or other values print usage and exit 1. Derive the latest release tag with `git describe --tags --abbrev=0 --match 'v[0-9]*.[0-9]*.[0-9]*' origin/main 2>/dev/null || echo v0.0.0`, validate the result against the `vX.Y.Z` regex, and fail closed with `latest release tag is not valid vX.Y.Z: $LATEST` if it does not match. Increment the requested component with decimal arithmetic.
6. Reject an existing remote tag first: query `git ls-remote --tags origin "refs/tags/$TAG"`. If the command fails, print `failed to list remote tags` and exit 1. If output is non-empty, print `tag already exists on origin: $TAG` and exit 1.
7. Reject an existing local tag: `git rev-parse --verify --quiet "refs/tags/$TAG"` success prints `tag already exists locally: $TAG` and exits 1.
8. Create the tag at the verified SHA: `git tag "$TAG" "$HEAD_SHA"`. If creation fails, exit 1 without touching any existing tag.
9. Push `git push origin "refs/tags/$TAG"`. If push fails, delete only the local tag created in step 8 (`git tag -d "$TAG"`) print `failed to push tag $TAG` and exit 1.
10. Print `Release tag $TAG pushed for $HEAD_SHA.` followed by the Actions URL.

Use these distinctive error messages: `release requires branch main`, `release requires a clean working tree`, `failed to fetch origin:`, `HEAD does not match origin/main:`, `latest release tag is not valid vX.Y.Z:`, `tag already exists on origin:`, `tag already exists locally:`, and `failed to push tag`.

### 6. Combined Slice 3+4 infra rollout (`infra/cicd.ts`, `infra/web.ts`, `infra/index.ts`)

Land this combined scope as three sequential main merges with separate read-only previews and CI applies. Do not merge one branch containing all phases.

**Phase A: prep apply**

`infra/cicd.ts`:

- Keep `deploySa` as the Pulumi/CI deploy SA.
- Add project IAM members for `serviceAccount:${deploySa.email}` with roles `roles/iam.workloadIdentityPoolAdmin` (logical name `deploy-sa-workload-identity-admin`) and `roles/iam.roleAdmin` (`deploy-sa-role-admin`). Do not attach them to consumers in this phase; propagation happens before Phase B.
- Create a dedicated web runtime service account `web-runtime-sa`, `accountId: "web-runtime"`, display name `Web Runtime`.
- Grant the runtime SA project roles `roles/datastore.user`, `roles/aiplatform.user`, and `roles/cloudtrace.agent` via `gcp.projects.IAMMember`. Do not create the custom session-cookie role or bind it in Phase A.
- Do not remove or duplicate `roles/iam.serviceAccountUser`: `deploy-sa-act-as` project-level binding already lets `github-deploy` act as runtime service accounts and covers Cloud Run deploy actAs; do not add a per-SA binding.
- Create the CI Firestore service account `github-ci-firestore-sa`, `accountId: "github-ci-firestore"`, display name `GitHub CI Firestore`, and grant only `roles/datastore.user` via `ci-firestore-datastore-user`.
- Return `webRuntimeSa` and `ciFirestoreSa` from `createCiCd`; keep the WIF provider mappings/condition exactly as current repository-only values in Phase A.

`infra/web.ts` (Phase A state):

- Accept both `deploySaEmail` and `webRuntimeSaEmail`; keep both Cloud Run services using `deploySaEmail`.
- Keep existing `web-sa-embeddings-read` binding for `deploySaEmail` and add a new `web-runtime-embeddings-read` binding with `roles/storage.objectViewer` for `webRuntimeSaEmail`.
- Return dev/prod services.

`infra/index.ts` (Phase A state):

- Destructure `ciFirestoreSa` and `webRuntimeSa` from `createCiCd`, keep `deploySa.email` for ingest, pass both `deploySaEmail` and `webRuntimeSaEmail` to `createWebServices`, and export `ciFirestoreServiceAccount: ciFirestoreSa.email` as a stack output.

**Key rotation after Phase A**

- After Phase A applies, require the old key owner/key id already recorded in operator secret store/docs; if absent, identify read-only from operator store (`client_email`/`private_key_id`) or enumerate project user-managed keys as candidates and proceed only when a single unambiguous old owner/key is found; stop otherwise. Do not attempt to copy `FIRESTORE_SERVICE_ACCOUNT_KEY_B64` from GitHub (secrets are not readable); if no prior secret value/old key JSON is stored, rollback is creating a replacement key on the recorded old owner. Create a new key for `github-ci-firestore@pokemon-496719.iam.gserviceaccount.com`, base64-encode and set the GitHub secret without printing it, verify manual CI, delete old key and confirm keys list/no other user-managed keys remain on old owner, then review and delete legacy GitHub secret `FIRESTORE_SERVICE_ACCOUNT_KEY` after confirming no workflow consumes it. Document procedure in `docs/infrastructure.md`; do not store key material in Pulumi state.

**Phase B: WIF and custom role apply**

`infra/cicd.ts`:

- Update WIF provider mappings to `google.subject: assertion.sub`, `attribute.repository: assertion.repository`, `attribute.ref: assertion.ref`, `attribute.ref_type: assertion.ref_type`, `attribute.event_name: assertion.event_name`, and `attribute.environment: assertion.environment`.
- Set `attributeCondition` to `attribute.repository == "cdierkens/pokedojo" && ((attribute.event_name == "push" && attribute.ref == "refs/heads/main") || (attribute.event_name == "push" && attribute.ref_type == "tag" && attribute.ref.startsWith("refs/tags/v") && attribute.environment == "production") || (attribute.event_name == "workflow_dispatch" && attribute.ref == "refs/heads/main"))`.
- Create `gcp.projects.IAMCustomRole("web-session-cookie-role", { project, roleId: "pokedojoWebSession", title: "PokeDojo Web Session Cookie", permissions: ["firebaseauth.users.createSession"] })` (the installed `@pulumi/gcp` 9.23.0 uses `projects.IAMCustomRole`) and bind it to `webRuntimeSa` via `gcp.projects.IAMMember("web-runtime-session-cookie", { role: webSessionCookieRole.name, ... })`.
- No Cloud Run service-account changes in Phase B; `infra/web.ts` and `infra/index.ts` remain at Phase A state.

**Phase C: web runtime cutover apply**

`infra/web.ts`:

- Remove `deploySaEmail` input; take `webRuntimeSaEmail: pulumi.Output<string>`.
- Set both `pokedojo-web-dev` and `pokedojo-web-prod` Cloud Run template `serviceAccount` to `webRuntimeSaEmail`.
- Remove old `web-sa-embeddings-read` binding for `deploySaEmail`; keep `web-runtime-embeddings-read` for `webRuntimeSaEmail`.
- Do not grant runtime SA any IAM admin, Cloud Run admin, Artifact Registry, BigQuery admin, storage admin, or Pulumi state roles.

`infra/index.ts`:

- Stop passing `deploySaEmail` to `createWebServices`; pass only `webRuntimeSaEmail: webRuntimeSa.email`; keep `deploySa.email` for `createIngestInfra`; export `ciFirestoreServiceAccount`.

### 7. Docs

- `docs/agents/release.md`:
  - Preserve #636 release-notes flow and manual `release_notes` data caveat while adding release protection.
  - Production release command becomes `pnpm release patch` (or `minor|major|vX.Y.Z`) from clean `main` equal to freshly fetched `origin/main`; document preconditions, that malformed tags fail the pre-auth guard, and existing tags are rejected.
  - Keep explicit `git tag vX.Y.Z <main-sha> && git push origin vX.Y.Z` fallback with same clean-main/merged-main conditions.
  - Document `environment: production` approval before deploy, `can_admins_bypass: false`, `prevent_self_review: false`, `v*` tag ruleset, main-only manual dispatch, and that admin bypass is disabled.
  - Replace old-tag-rerun rollback with operator image update or forward-fix release on `main`; state legacy tag workflows lack the production environment claim and WIF rejects them.
  - Add inspection/recovery commands for `/rulesets`, `/environments/production`, `/environments/production/deployment-branch-policies`, including disable/delete broken ruleset, update reviewer/policy with `can_admins_bypass: false`, exact `PUT /repos/cdierkens/pokedojo/rulesets/30985572` payloads for `bypass_actors: []` and RepositoryRole 5 restore with `current_user_can_bypass` verification, `gh workflow disable/enable release.yml` commands, and break-glass WIF recovery procedure (clear bypass, disable Release workflow, verify no new Release run, merge WIF revert to main, then `pulumi up --yes --stack dev` from clean main with operator pokedojo profile/credentials, restore environment-claim-aware WIF and verify negative tests). Do not use gcloud to mutate IAM.
  - Rewrite freeze and rollback-coupling sections in concrete state terms without undefined temporary slice references: freeze enforces empty ruleset `bypass_actors` plus disabled `release.yml` workflow so `v*` tags cannot be pushed and pre-patch runs cannot be rerun; Phase B sequence runs positive checks and branch-only negative workflow first, then restores RepositoryRole 5 bypass, confirms throwaway commit has `.github/workflows/release.yml` removed and no Release run, runs tag negative test, deletes tag, and only after freeze lift re-enables Release workflow; freeze reinstated on WIF revert with clear bypass/disable workflow/no-new-run check.
- `.agents/skills/checking-deploy-status/SKILL.md`:
  - Update command block/notes: clean `main` matching `origin/main`, malformed/stale tags fail, release pauses for `production` environment approval; `pnpm release` rejects dirty, stale, non-main, existing tags; the pre-auth guard rejects malformed/non-`vX.Y.Z` tags and non-ancestor commits.
- `docs/infrastructure.md`:
  - Remove stale hard-coded total resource count; point to Pulumi state (`pulumi stack --show-urns`) and update resource table instead of guessing a total (approved spec relaxation).
  - Update WIF condition/claims, deploy SA role list including `workloadIdentityPoolAdmin` and `roleAdmin`, and single source of truth for `roles/iam.serviceAccountUser` (project-level; no per-SA duplicate). Keep service-account IAM bullets out of Bucket-level section.
  - Document web runtime SA email/roles (Firestore user, Vertex user, Cloud Trace agent, embeddings object viewer, custom session-cookie role) and that it is not deploy SA; document Phase A/B/C apply order and preview/apply for each phase.
  - Document CI Firestore SA email, `roles/datastore.user`, secret `FIRESTORE_SERVICE_ACCOUNT_KEY_B64` consumers, key rotation precondition (old owner/key id already recorded in operator store or unambiguous candidate; no copy from GitHub; replacement-key recovery on old owner if no prior secret backup), manual CI verification, revoke old key, verify no other user-managed keys on old owner, delete legacy `FIRESTORE_SERVICE_ACCOUNT_KEY` secret after confirming no consumers, old/new owner emails/key ids after rotation, #631 overlap note, and follow-up WIF replacement.
  - Document break-glass recovery details and freeze coupling; mention production environment `can_admins_bypass: false`/`prevent_self_review: false`.
  - Note security rotation completed 2026-12-31 (passphrase and provider credentials rotated; old passphrase rejected; old YouTube key/MailerSend token/Google OAuth secret revoked; literal removed from docs/main; old passphrase remains only in git history).
- Slice 5 documentation confirmation: confirm `docs/agents/release.md` approval and rollback steps match observed behavior after real release and add operator notes.

## Data and interface shapes

- `scripts/release-guard.sh`: positional args `<tag> <sha>`, no stdout contract beyond one success line, stderr for failures, exit 0 success, exit 1 validation/ancestry/fetch failure, exit 2 usage.
- `scripts/release.sh`: existing CLI shape `pnpm release [patch|minor|major|vX.Y.Z]`; same success message; nonzero on branch/clean/fetch/mismatch/tag-exists/tag-create failure; tag value `vMAJOR.MINOR.PATCH` with no leading zeros.
- GitHub Actions job conditions:
  - `deploy-infra`, `deploy-web`, `deploy-ingest` in `ci.yml`: require `github.ref == 'refs/heads/main'`.
  - `pulumi-up` in `deploy-infra.yml`: require `github.ref == 'refs/heads/main'`.
  - `deploy-web` in `release.yml`: `environment: production`, pre-auth `scripts/release-guard.sh`.
- WIF claims:
  - mapped attributes: `repository`, `ref`, `ref_type`, `event_name`, `environment`.
  - allowed combinations: `push` + `refs/heads/main`; `push` + `ref_type == tag` + `ref` starting `refs/tags/v` + `environment == production`; `workflow_dispatch` + `refs/heads/main`.
  - denied: all PR refs, non-main branch refs, non-`v` tags, tag workflows without environment production.
- Web runtime IAM: `roles/datastore.user`, `roles/aiplatform.user`, `roles/cloudtrace.agent`, embeddings bucket `roles/storage.objectViewer`, custom role `projects/pokemon-496719/roles/pokedojoWebSession` with `firebaseauth.users.createSession`; deploy SA uses the existing project-level `roles/iam.serviceAccountUser` for actAs (no per-SA duplicate).
- CI Firestore IAM: service account `github-ci-firestore@pokemon-496719.iam.gserviceaccount.com`, project role `roles/datastore.user`.
- GitHub settings:
  - ruleset target `tag`, include `refs/tags/v*`, enforcement `active`, rules `creation`, `update`, `deletion`, bypass actor only `actor_type: RepositoryRole`, `actor_id: 5`, `bypass_mode: always` outside the freeze; during the freeze `bypass_actors` is empty (applied live after the v0.22.1 freeze breach), `release.yml` workflow is disabled (`disabled_manually`), and admin bypass/workflow are restored only through the documented Phase B transition and freeze lift.
  - environment `production`, required reviewer user `cdierkens`, `can_admins_bypass: false`, `prevent_self_review: false`, deployment branch policy custom tags pattern name `v*` type `tag` with protected branches disabled.
- No Firestore schema, application data, or API contract changes.

## Test cases

All new tests live under `scripts/lib/` in the existing `@pokedojo/scripts` Vitest package and use temp git repositories with a local bare `origin`. Tests must not touch the real workspace repository or network.

### `scripts/lib/release-guard.test.ts`

1. `accepts vX.Y.Z tag whose commit is an ancestor of origin/main`: create bare origin + clone with two commits on main; tag the older commit and ensure origin/main points at the newer commit; run guard with `v1.2.3` and the older commit SHA; expect exit 0, stdout contains `on origin/main`, and local/remote tag lists are unchanged (guard creates no tags).
2. `accepts a commit after origin/main is refreshed`: create a clone, then advance remote main from a second clone; run guard in the first clone with the new main commit SHA; expect exit 0 (proves it fetches/uses refreshed `refs/remotes/origin/main`).
3. `rejects malformed tags`: loop `v1.02.3`, `v01.2.3`, `v1.2`, `v1.2.3-rc1`, `release-1`; each run exits 1 and stderr contains `vX.Y.Z`.
4. `rejects a tag commit not on origin/main`: create a side branch commit not merged into main, run guard with its SHA and `v9.9.9`; expect exit 1 and stderr contains `not an ancestor of origin/main`.
5. `fails closed when origin main cannot be fetched`: temp repo with no origin or invalid origin URL; expect nonzero exit and stderr mentions fetch/origin; must not print success.
6. `rejects missing or wrong argument count`: zero, one, or three arguments each exit 2 with usage text; two arguments where tag is empty or sha is empty also each exit 2 with usage text.

### `scripts/lib/release-script.test.ts`

Tests invoke current `scripts/release.sh` and assert exact distinctive messages so they fail against old script.

1. `refuses a non-main branch`: temp repo on feature branch with clean tree and valid remote; run `release.sh v1.2.3`; expect exit 1, stderr `release requires branch main`, no local/remote tags.
2. `refuses a dirty working tree`: clean main equal origin/main, modify tracked file; run `release.sh patch`; exit 1, stderr `release requires a clean working tree`, no tags.
3. `refuses stale local main behind origin/main`: create second commit on origin/main via second clone; local main behind; run release; exit 1, stderr `HEAD does not match origin/main:`, no tag.
4. `refuses local main ahead of origin/main`: add unpushed local commit on main; run release; exit 1, stderr `HEAD does not match origin/main:`, no tag.
5. `refuses failed fetch or missing origin`: remove/break origin; run release; exit 1, stderr `failed to fetch origin:`, no tag action, no success stdout.
6. `refuses existing local tag`: create local tag `v1.2.3` only; run `release.sh v1.2.3`; exit 1, stderr `tag already exists locally: v1.2.3`, tags unchanged.
7. `refuses existing remote tag`: create/push `v1.2.3` to bare origin from second clone; run `release.sh v1.2.3`; exit 1, stderr `tag already exists on origin: v1.2.3`, remote tag remains at original commit.
8. `pushes explicit vX.Y.Z tag for clean main equal origin/main`: run `release.sh v1.2.3`; exit 0, stdout `Release tag v1.2.3 pushed for <full HEAD SHA>.`, remote/local tag points at HEAD.
9. `computes patch/minor/major bumps from origin/main semver tags`: tag origin/main `v1.2.3`; run each bump in isolated repo; expect `v1.2.4`, `v1.3.0`, `v2.0.0`.
10. `defaults to patch when no argument is given`: clean main with `v1.2.3` on origin/main; run `release.sh` with no args; expect exit 0, stdout `Release tag v1.2.4 pushed for <full HEAD SHA>.`, remote tag created.
11. `rejects invalid bump/tag arguments and creates no tags`: run `bogus`, `v1.2`, `v1.02.3`, empty string `""`, and `patch extra`; each exits 1, stderr contains `Usage: pnpm release [patch|minor|major|vX.Y.Z]`, no local/remote tags.
12. `ignores arbitrary non-release tags when computing bumps`: create commit1 tagged `v1.2.3`, then commit2 on origin/main tagged `9.9.9`; run `release.sh patch` on clean main equal origin/main; expect `v1.2.4` pushed, proving `--match`/validation ignores `9.9.9`.
13. `fails closed when the latest matching tag is not valid vX.Y.Z`: create `v1.2.3` then `v1.2.4-rc1` on a newer origin/main commit; run `release.sh patch`; exit 1, stderr `latest release tag is not valid vX.Y.Z: v1.2.4-rc1`, no new local/remote tag.
14. `deletes local tag if push fails`: bare origin pre-receive hook rejects `refs/tags/*`; run `release.sh v1.2.3`; exit 1, stderr `failed to push tag v1.2.3`, local/remote tag absent.

### Workflow and infrastructure verification cases

14. Workflow guard order: static check `release.yml` contains `environment: production`, `fetch-depth: 0`, `scripts/release-guard.sh` before `google-github-actions/auth@v2`; actionlint validates syntax.
15. Main-ref guards: `ci.yml` deploy jobs and `deploy-infra.yml` job contain `github.ref == 'refs/heads/main'` before auth; controlled non-main dispatch after merge shows deploy jobs skipped and no auth step runs.
16. GitHub environment protection: live `production` environment has reviewer `cdierkens`, deployment tag policy `v*`, `can_admins_bypass: false`, and `prevent_self_review: false`.
17. Combined Slice 3+4 phase preview gates: Phase A preview contains only deploy-SA role bindings, web runtime SA/project roles/new runtime bucket binding, CI Firestore SA/datastore binding, and output; Phase B preview contains only WIF provider update and custom role/binding (plus semantically equal dashboard refresh); Phase C preview contains only two Cloud Run service-account switches and removal of old deploy-SA bucket binding. Stop on any other or destructive diff.
18. Break-glass dry-run: from a clean `main` checkout with `doctor.sh` passing and pokedojo gcloud/Pulumi profile, run read-only `pulumi preview --stack dev` with operator credentials (no WIF); confirm it reads the stack and record the command path. Do not actually break WIF to test recovery.
19. Key rotation after Phase A: precondition old key owner/key id recorded in operator store/docs or unambiguous read-only candidate (stop otherwise); no copy from GitHub; create new key for `github-ci-firestore`, update `FIRESTORE_SERVICE_ACCOUNT_KEY_B64`, run manual CI (`gh workflow run ci.yml -f deploy_target=none`) confirming `set-catalog-check` and E2E pass; delete old key and confirm keys list/no other user-managed keys on old owner; review/delete legacy `FIRESTORE_SERVICE_ACCOUNT_KEY` secret after confirming no consumers; verify rollback uses preserved secret or replacement key on recorded old owner and keeps old key active if CI fails.
20. Phase B WIF negative/positive tests: after Phase B merge+apply, positive `workflow_dispatch` from main (`deploy-infra.yml` and `ci.yml` dev web) authenticate and succeed; negative throwaway branch removes `release.yml`, adds throwaway `on: push` branch/tag workflow without environment, fails at auth with provider-condition denial, no `release.yml` run triggers; temp tag/branch deleted; stop/revert WIF if release run triggers or auth succeeds.
21. Phase C runtime smoke: after Phase C merge+apply, both web services run as `web-runtime`; dev `/auth/session` anonymous exchange works, signed-in session bootstrap succeeds, Workshop read/write works for guest and signed-in, `/toolbelt/card-search` free-text query exercises parser/embeddings, Cloud Run logs/Cloud Trace have no permission errors.
22. Slice 5 release: after Phases A-C and WIF checks, `pnpm release patch` pauses at `production` approval, approve as `cdierkens`, deploy image matches tag/SHA, routes `/`, `/release-notes`, `/newsletter`, `/toolbelt/card-search`, `/auth/session` healthy.

## Verification commands

Repository checks in the ticket worktree:

- `actionlint .github/workflows/release.yml .github/workflows/ci.yml .github/workflows/deploy-infra.yml`
- `bash -n scripts/release.sh scripts/release-guard.sh`
- `shellcheck scripts/release.sh scripts/release-guard.sh`
- `pnpm --filter @pokedojo/scripts exec vitest run lib/release-guard.test.ts lib/release-script.test.ts`
- `pnpm --filter infra typecheck`
- `pnpm lint && pnpm typecheck && pnpm test`

Live GitHub settings (Slice 1; `gh` authenticated as admin). Do not merge `release.yml` environment change until these pass; stop and escalate if ruleset/protected environment cannot be created or verified:

- `gh api /repos/cdierkens/pokedojo/rulesets` shows active tag ruleset for `refs/tags/v*`; during the freeze `bypass_actors` is empty (`current_user_can_bypass: never`), `gh workflow list --all` shows Release (Production) `disabled_manually`, and restore/enable happen via the documented transition after Phase B positive + branch negative checks and throwaway-tag safety pre-checks.
- `gh api /repos/cdierkens/pokedojo/environments/production` shows reviewer `cdierkens`, `can_admins_bypass: false`, `prevent_self_review: false`.
- `gh api /repos/cdierkens/pokedojo/environments/production/deployment-branch-policies` shows name `v*`, type `tag`.
- `gh run list --workflow=release.yml --limit=5` shows no release run during the freeze before restricted WIF passes.
- Environment setup (already applied; reproduce if needed): resolve reviewer user id `4812409`; PUT `/repos/cdierkens/pokedojo/environments/production` with body `{"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true},"reviewers":[{"type":"User","id":4812409}],"can_admins_bypass":false,"prevent_self_review":false}`; POST `/deployment-branch-policies` `{"name":"v*","type":"tag"}`.
- Ruleset create example: POST `/repos/cdierkens/pokedojo/rulesets` with name `Release tag protection`, target `tag`, enforcement `active`, conditions.ref_name.include `["refs/tags/v*"]`, exclude `[]`, rules creation/update/deletion, bypass_actors `[{"actor_id":5,"actor_type":"RepositoryRole","bypass_mode":"always"}]`.

Post-merge operator checks (use a `doctor.sh`-passing operator shell; verify gcloud project `pokemon-496719` and Pulumi backend `gs://pokedojo-pulumi-state-pokemon-496719`, never print secrets):

- **Break-glass dry-run:** from a clean `main` checkout in operator shell, run read-only `pulumi preview --stack dev` with operator credentials (no WIF); confirm it reads the stack and record the command path. Do not break WIF to test.
- **Phase A pre-merge:** read deploy SA roles with `gcloud projects get-iam-policy pokemon-496719 --flatten="bindings[].members" --filter="bindings.members:serviceAccount:github-deploy@pokemon-496719.iam.gserviceaccount.com"`; run read-only `pulumi preview --stack dev` from Phase A worktree; expect only the two deploy-SA role bindings, web runtime SA and its project/bucket bindings, CI Firestore SA/datastore binding, and new output. Stop on unrelated/destructive changes. Merge Phase A; confirm merge-push CI `deploy-infra` authenticates and applies preview; record run URL. Confirm live IAM roles and wait for propagation.
- **Key rotation after Phase A:** precondition: confirm old key owner/key id already recorded in operator store/docs; otherwise identify read-only from operator store or enumerate user-managed keys across project SAs, treat as candidates and stop unless single unambiguous old owner/key is found. Do not try to copy `FIRESTORE_SERVICE_ACCOUNT_KEY_B64` from GitHub; GitHub secrets cannot be read back. If no prior secret value/old key JSON is in operator store, recovery is creating a replacement key on recorded old owner. Create new key for `github-ci-firestore@pokemon-496719.iam.gserviceaccount.com`, base64-encode and set secret via `gh secret set` without printing; `gh workflow run ci.yml -f deploy_target=none` and watch `set-catalog-check`/E2E pass; delete old key and confirm keys list/no other user-managed keys remain on old owner; review/delete legacy `FIRESTORE_SERVICE_ACCOUNT_KEY` secret after confirming no workflow consumes it. If manual CI fails, restore preserved secret and keep old key active; stop. Record old/new owner emails and key ids in `docs/infrastructure.md`.
- **Phase B pre-merge:** run read-only `pulumi preview --stack dev` from Phase B worktree; expect only WIF provider mapping/condition update and custom role/binding (plus semantically equal dashboard refresh if present), no Cloud Run service-account changes. Merge Phase B; confirm merge-push CI `deploy-infra` authenticates under old provider, applies preview; record run URL. Inspect live WIF mappings/condition with `gcloud iam workload-identity-pools providers describe github-actions --location=global --workload-identity-pool=github --project=pokemon-496719 --format=json`. Run positive WIF checks (`gh workflow run deploy-infra.yml --ref main`, `gh workflow run ci.yml --ref main -f deploy_target=web`) and confirm auth/dev deploy succeed. Run negative WIF checks in two stages while freeze controls are active: create temp branch from current main, remove `.github/workflows/release.yml` from throwaway commit, add throwaway `on: push` branch/tag workflow with `permissions: id-token: write` and no environment; first push only the branch (bypass still empty, workflow disabled), confirm throwaway branch run fails at auth with provider-condition denial and no `release.yml` run triggers. Then restore RepositoryRole 5 admin bypass via the documented ruleset PUT payload, verify it, confirm throwaway commit has no `release.yml` and no Release run exists, push temporary non-release `v*` tag to same commit, confirm only throwaway tag run triggers, fails at provider-condition denial, no `release.yml` run starts; delete tag/branch. If any release run triggers or auth succeeds, stop, clear bypass, disable workflow, revert WIF, reinstate freeze. After tag negative test passes, re-enable Release workflow and keep bypass for freeze lift. Wait for custom-role binding propagation before Phase C.
- **Phase C pre-merge:** run read-only `pulumi preview --stack dev` from Phase C worktree; expect only Cloud Run service-account changes on dev and prod and removal of old deploy-SA bucket binding, no image changes. Merge Phase C; confirm merge-push CI `deploy-infra` authenticates under new WIF push-main condition and applies preview; record run URL. Verify `gcloud run services describe` shows both web services on `web-runtime`; smoke `/auth/session`, Workshop read/write (guest and signed-in), `/toolbelt/card-search` free-text parser/embedding path, and inspect Cloud Run logs/Cloud Trace for permission errors.
- **Slice 5:** confirm Phase C merge-push auth success; then `pnpm release patch` from clean main, observe waiting for `production` approval, approve as `cdierkens`, `gh run view` success; `gcloud run services describe pokedojo-web-prod --region us-central1 --project pokemon-496719 --format='value(spec.template.spec.containers[0].image)'` matches tag; `git rev-parse <tag>` equals release commit; live smoke `/`, `/release-notes`, `/newsletter`, `/toolbelt/card-search`, anonymous `/auth/session` flow; check Cloud Run logs.

## Docs and generated updates

- Update `docs/agents/release.md` as listed in Code touchpoints (preserve #636 release notes; new freeze wording; can_admins_bypass false; break-glass recovery; no undefined temporary slice refs).
- Update `.agents/skills/checking-deploy-status/SKILL.md` command block/notes including malformed tag failure.
- Update `docs/infrastructure.md` WIF condition/claims, deploy SA roles/actAs single source, web runtime SA roles, CI Firestore SA/key rotation including preserving old secret value, phase apply order, break-glass and security rotation notes; remove stale resource count rather than hard-coding.
- Add no generated files and no release notes (internal release/security change; not user-facing content).
- Record settings, IAM, and key rotation results in the ticket report and `docs/infrastructure.md`; if any step behaves differently, stop and return to planning.

## Rollback and stop points

- **Slice 1 settings:** disable/remove ruleset or environment through `gh api`; record change. Keep release freeze until restricted WIF positive/negative checks pass.
- **Slice 2 workflow/script:** revert workflow, guard, release script, and docs before restricted WIF is live. After WIF restriction, never revert Slice 2 alone; revert with WIF rollback and reinstated freeze, or restore environment gate first.
- **Phase A/B/C Pulumi:** each phase reverts through normal main merge + CI `deploy-infra`, not feature-branch `pulumi up`. Phase A rollback before key rotation leaves old key intact; after rotation, preserve/restore logic applies. Phase B WIF rollback must use the break-glass path if main CI cannot authenticate: clear ruleset bypass_actors and verify `current_user_can_bypass: never`, disable Release workflow and verify no new Release run, merge WIF revert to main, run `pulumi up --yes --stack dev` from clean main with operator profile/credentials, keep freeze and both controls until environment-claim-aware WIF condition restored and negative tests pass. Do not use gcloud to mutate IAM. Phase C rollback returns services to `github-deploy` while keeping restricted WIF/runtime identity; do not revert WIF condition as part of smoke rollback.
- **Key rotation:** precondition old owner/key id recorded/unambiguous; do not overwrite without a backup of the secret value or a documented replacement-key-on-old-owner recovery; on manual CI failure restore previous secret or create replacement key and keep old key active; stop and diagnose. If old key cannot be identified/revoked after new key passes, stop. Delete legacy `FIRESTORE_SERVICE_ACCOUNT_KEY` secret after confirming no consumers.
- **Slice 5 release:** if release fails after approval, revert production to previous image with operator update or forward-fix release from main; never rerun legacy tag workflows. If Phase C merge-push auth/apply check is missing/failed, stop before Slice 5.
- Stop and return to planning if: Slice 1 ruleset/environment cannot be verified or environment admin bypass cannot be disabled; `doctor.sh` fails or wrong project/backend; Phase A/B/C preview shows unintended/destructive changes; Phase B WIF positive test fails or negative test succeeds; Phase C runtime smoke reveals missing permission not in minimum role list; single-owner approval impossible; release guard/script tests cannot run; key rotation cannot preserve/restore or old key cannot be revoked; or live state contradicts plan.

## Open gaps

None. All plan decisions are settled; the live GCP audit, settings verification, and operator checks remain implementation gates recorded in plan/spec, not open design decisions.
