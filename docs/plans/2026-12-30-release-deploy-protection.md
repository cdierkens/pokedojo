---
title: Production release and deploy protection
status: active
date: 2026-12-30
---

# Production release and deploy protection

## Ticket

GitHub issue [#605](https://github.com/cdierkens/pokedojo/issues/605): Production follow-ups: release tag ruleset, production environment protection, and deploy credential scoping.

The problem is that production and manual deploy paths rely on write access and repository-scoped WIF without repository or GCP-side release boundaries. Current live state has no rulesets, no `production` environment, and only `Success` required on `main`. `.github/workflows/release.yml` deploys `pokedojo-web-prod` on any `v*` tag with WIF and no environment declaration. `ci.yml` and `deploy-infra.yml` allow manual dispatch with WIF. `github-deploy` carries broad project roles and is also the Cloud Run web runtime identity. `FIRESTORE_SERVICE_ACCOUNT_KEY_B64` is a long-lived key used by CI. `pnpm release` tags the current checkout, while the release docs say to tag an explicit merged `main` SHA.

Intended outcome and done criteria from the ticket:

- Add repository and GCP release protection: `v*` tag ruleset, protected `production` environment, release workflow environment gate, main-only manual dispatch guards, and restricted WIF.
- Split the public web runtime identity from the broad deploy identity and document the resulting roles.
- Rotate and least-privilege scope `FIRESTORE_SERVICE_ACCOUNT_KEY_B64`, with the owning service account and roles documented.
- Align `pnpm release`, `docs/agents/release.md`, and `.agents/skills/checking-deploy-status/SKILL.md` with safe merged-main tagging (#591).
- Exercise one real tag release, confirm it pauses for approval, and confirm the production image matches the tagged commit.

Source artifacts:

- Discovery: `docs/discoveries/2026-12-30-post-public-next-work.md`
- Discovery report: `docs/reports/discover-2026-12-30-post-public-next-work.report.json`
- Passing discovery challenge: `docs/reports/challenge-artifact-discovery-2026-12-30-post-public-next-work-round-3.report.json`

Worktree:

- Branch: `fix/605-release-deploy-protection`
- Path: `.worktrees/fix-605-release-deploy-protection`

Planning lens selection: none. The change touches GitHub Actions workflows, Pulumi/IAM configuration, a shell release command, and operator documentation. It does not change UI components, HTTP APIs, or database schemas/data migrations.

## Scope and non-goals

In scope:

1. GitHub live settings applied before workflow changes: an active `v*` tag ruleset with admin-only bypass, and a protected `production` environment with required reviewer and tag deployment policy. This prevents GitHub from auto-creating an unprotected environment when `release.yml` first references it.
2. Minimal release workflow protection on current `main`: `release.yml` declares `environment: production` on `deploy-web` and calls a testable pre-auth guard script that verifies the tag is a valid `vX.Y.Z` tag whose commit is an ancestor of freshly fetched `origin/main` before authenticating to GCP.
3. Main-ref guards on manual dispatch deploy paths in `ci.yml` and `deploy-infra.yml`, preserving manual dev recovery and Pulumi dispatch from `main`.
4. Safe release command and docs alignment for #591: `pnpm release` refuses stale, dirty, or non-main checkouts and only tags the verified `origin/main` commit; release docs and the checking-deploy-status skill agree on the command.
5. WIF restriction in Pulumi: map GitHub claims for ref, ref type, event, and environment, and accept only repository `cdierkens/pokedojo` with `push` to `main`, `push` to `v*` tags with `environment == "production"`, or `workflow_dispatch` from `main`. Legacy tag workflows without the production environment claim cannot exchange a WIF token.
6. A dedicated least-privilege web runtime service account used by both `pokedojo-web-dev` and `pokedojo-web-prod`, replacing the broad `github-deploy` runtime identity. Keep `github-deploy` for Pulumi and CI deploy jobs.
7. A Pulumi-managed CI Firestore service account with minimum Firestore roles; rotate the key material for `FIRESTORE_SERVICE_ACCOUNT_KEY_B64` as an operator secret step, verify CI, then revoke the old key. Document the service account, roles, and rotation procedure.
8. One real tag release verification after merge, approving the environment gate and confirming the deployed image and SHA.

Non-goals:

- Landing or rebasing #604's full main-defined `workflow_run` release gate, release-trigger stub, `ci-success-check.sh`, or `release-tag-check.sh`. #631 covers the fork-safe PR CI subset; release trust hardening beyond this ticket stays a later decision.
- Fork-safe PR CI, #602 cleanup, or moving `FIRESTORE_SERVICE_ACCOUNT_KEY_B64` off PR triggers. #631 owns those workflow changes; this plan only rotates and scopes the key.
- Replacing the long-lived Firestore key with WIF and deleting the secret. Deferred until #631 settles which workflows still consume it.
- Further splitting `github-deploy` into separate Pulumi deploy and CI deploy identities. The deploy SA remains the broad Pulumi administration identity for now; this plan documents the residual risk.
- Production ingest or infrastructure deploys; only the production web release path is in scope.

## Behavior and systems model

Actors and paths:

- A release operator tags a merged `main` commit through `pnpm release` or the documented explicit `git tag` fallback. A `vX.Y.Z` tag push triggers `release.yml`. `deploy-web` requires the `production` environment approval before it authenticates with WIF and updates `pokedojo-web-prod`. The WIF provider additionally requires `attribute.environment == "production"` for tag pushes, so a legacy tag workflow without `environment: production`, or a re-run of an old release run, cannot exchange a token.
- A repository writer can dispatch `ci.yml` or `deploy-infra.yml`. Jobs only run when the selected ref is `refs/heads/main`; dispatch from another branch or tag skips the deploy job and cannot obtain WIF credentials.
- A PR or non-main branch workflow has repository claim `cdierkens/pokedojo` only when run in this repo, but its OIDC `ref`, `event_name`, or missing production environment does not match allowed release/main claims, so WIF token exchange fails.
- Public web requests run as the web runtime SA. The runtime SA can read/write Firestore through the Admin SDK, create Firebase session cookies, read the embeddings bucket, call Vertex AI for Card Search parser/embeddings, and export Cloud Trace spans. It has no IAM, Cloud Run admin, Artifact Registry, BigQuery admin, or Pulumi state access.
- CI Firestore checks authenticate with the rotated long-lived key for its least-privilege service account.

Failure and state transitions:

- Tag not ancestor of `origin/main`: release guard fails before WIF auth; no image build or Cloud Run update.
- Tag does not match `vX.Y.Z`: release guard fails before WIF auth.
- Environment approval pending: deploy job waits; no GCP auth yet because environment approval happens at job start before steps.
- Environment rejected or timed out: deploy job does not run; production stays on previous revision.
- Non-main dispatch: deploy job skips; no credentials are issued.
- WIF condition mismatch, including a legacy tag workflow without the production environment claim: `google-github-actions/auth` fails; deploy job stops before any GCP mutation.
- Web runtime permission gap: auth/session, Firestore, embeddings, Vertex Card Search, or trace export calls return permission errors in smoke checks; rollback the Pulumi change or add the missing minimal role after verifying need.
- Firestore key rotation failure: CI Firestore-backed jobs fail; keep the old key until the new key passes a manual CI run, then revoke the old key.
- Release rollback: production reverts to the previous image with an operator image update or a forward-fix release on `main`; docs must stop recommending a rerun of an old tag workflow because legacy tag workflows lack the required production environment claim.

System boundaries:

- GitHub repository settings and Actions are the release-control boundary.
- GCP IAM/WIF is the cloud authentication boundary.
- Pulumi `infra/` owns GCP resources and IAM bindings; GitHub repository settings have no IaC and are applied through `gh api` with verified commands documented in `docs/agents/release.md`.
- No application feature behavior changes. The web server keeps using ambient Google credentials in Cloud Run; only the runtime service account changes.

## Approach and tradeoffs

Chosen approach:

- Patch current `release.yml` minimally instead of waiting for #604. Add the production environment gate and a pre-auth tag guard on current `main`; leave #604's main-defined workflow rewrite out because it is conflicting, dirty, and blocked by review findings, and #631 handles the public PR CI split.
- Include #591 in this ticket so the tag creation path matches the tag protection model. `pnpm release` becomes safe by refusing stale, dirty, or non-main checkouts and using the verified fetched `origin/main` commit. This avoids a separate release-command change later.
- Restrict WIF at the provider condition and split only the web runtime identity now. The deploy SA stays for Pulumi/CI jobs because Pulumi manages project IAM and many resources; tightening that identity is a larger migration. Splitting the web runtime removes the highest-risk exposure: a public service no longer runs as project IAM admin.
- Keep manual dispatch for dev recovery and Pulumi, guarded to `main`, instead of removing recovery paths or adding a second approval environment for dev infrastructure.
- Rotate and scope the Firestore key now. Replacing it with WIF is stronger long term but overlaps #631's pending workflow rewrite and would mix two workstreams.
- Add an operator-credential break-glass path for a WIF condition that denies main CI. A normal revert through a main merge still needs CI WIF auth to apply. The documented path first reinstates the release freeze controls: clear ruleset `bypass_actors` and verify `current_user_can_bypass: never`, disable `release.yml`, and verify no new Release run. It then merges the WIF revert to `main` (PR merge itself does not require WIF) and applies it with `pulumi up --yes --stack dev` from a clean `main` checkout using the pokedojo operator profile, keeping the freeze and both controls until the restricted WIF condition is restored, its boundary tests pass, and normal main CI auth is green.
- Combine Slice 3 and Slice 4 at plan scope and land the combined rollout as three sequential main applies: Phase A grants the deploy SA's two IAM admin roles and creates the runtime SA/roles/buckets and CI Firestore SA; Phase B updates WIF and creates the custom session-cookie role; Phase C switches the web Cloud Run services to the runtime SA and removes the old deploy-SA bucket binding. Live IAM inspection on 2026-12-31 showed the deploy SA lacks `roles/iam.workloadIdentityPoolAdmin` and `roles/iam.roleAdmin`, so those grants and the runtime/custom-role bindings must propagate before later resources use them.

Tradeoffs:

- #604's release gate verifies CI `Success` and content E2E before production deploy; the minimal release workflow keeps current typecheck/lint/unit checks and adds tag/main ancestry plus environment approval, not full CI/e2e re-verification. Tag ruleset and safe release command reduce the remaining risk.
- Dedicated web runtime SA adds another identity and requires careful role discovery and smoke testing. It removes broad deploy permissions from the public runtime, which matters more than the extra setup.
- Keeping `github-deploy` broad for Pulumi leaves residual deploy-identity risk; documented for a later split instead of expanding this ticket.
- Keeping the Firestore key until after #631 leaves a long-lived secret in CI temporarily; rotation and least-privilege roles reduce immediate exposure. A follow-up should replace it with WIF after #631.
- Manual dispatch remains available to write-scoped users on `main`; tag ruleset and environment protection do not restrict dev dispatches beyond main-ref and WIF ref constraints.

## Decisions

Settled with the human in the 2026-12-30 grilling round:

1. Minimal `release.yml` patch now: add `environment: production` and pre-auth tag/main guard; do not adopt #604's full release gate in this ticket. Reason: #604 is blocked and dirty; #631 covers the fork-safe CI subset; this closes production approval now. Apply the protected environment and tag ruleset first so the environment declaration cannot create an unprotected environment.
2. Include #591 in this ticket: safe `pnpm release` checks plus docs and skill alignment. Reason: tag protection and the real tag release depend on not tagging stale or worktree commits.
3. Restrict WIF to repository plus `main`/`v*` release refs, requiring the `production` environment claim on tag deploys, and create a dedicated least-privilege web runtime SA for dev and prod; keep `github-deploy` for Pulumi/CI deployment. Reason: removes project-admin runtime access from the public web service without a full deploy-identity migration and blocks legacy tag workflows that predate the environment gate.
4. Keep manual dispatch for `ci.yml` and `deploy-infra.yml`, guarded to `main`; production gate is only the `production` environment. Reason: preserves recovery and Pulumi paths while removing non-main dispatch risk.
5. Provision a Pulumi-managed CI Firestore service account with minimum Firestore roles, rotate `FIRESTORE_SERVICE_ACCOUNT_KEY_B64` key material through an operator secret step, verify CI, then revoke the old key; defer WIF replacement until after #631. Reason: closes exposure without overlapping #631's workflow rewrite and keeps all GCP IAM changes in Pulumi.
6. Add an explicit break-glass recovery path for a WIF condition that denies main CI: first reinstate the release freeze controls (clear ruleset bypass_actors and verify current_user_can_bypass never, disable release.yml, verify no new Release run), then merge a WIF revert to `main` and run `pulumi up --yes --stack dev` from a clean `main` checkout with the pokedojo operator profile and credentials; keep the freeze and both controls until an environment-claim-aware WIF condition is restored and its boundary tests pass. Reason: normal main-merge CI rollback cannot authenticate when WIF is the broken step; approved by Chris on 2026-12-31.
7. Combine Slice 3 and Slice 4 at plan scope and land them as three sequential main applies (Phase A prep, Phase B WIF and custom role, Phase C web runtime cutover), with the CI Firestore key rotation after Phase A. Reason: live IAM shows the deploy SA lacks the WIF/role admin roles and the runtime/custom-role bindings must propagate before service cutover; approved by Chris on 2026-12-31.

Routine agent decisions recorded for visibility:

- Repository settings apply live through `gh api` and are documented in `docs/agents/release.md`; no new IaC for GitHub settings.
- Production environment required reviewer is repo owner `cdierkens`; deployment policy allows tag pattern `v*`.
- Tag ruleset targets `refs/tags/v*`, blocks creation, update, and deletion, and bypasses only the repository admin role.
- Release workflow guard is a small testable script (`scripts/release-guard.sh`) run before `google-github-actions/auth`; it checks both tag format `vX.Y.Z` and ancestry of the tagged SHA in `origin/main`.
- Manual dispatch guards use `github.ref == 'refs/heads/main'` on deploy jobs.
- `pnpm release` is the canonical production release command; the docs keep an explicit merged-main `git tag` fallback with the same preconditions.
- All GCP IAM resources, including the CI Firestore service account and its role bindings, are created or changed through Pulumi, not gcloud mutations. Creating, uploading, and revoking service-account key material and updating the GitHub secret remain operator secret steps because private key material must not enter Pulumi state.

No glossary term or ADR was written; the decisions are recorded in this plan.

## Rejected alternatives

- **Rebase and land #604's full release gate now:** stronger workflow-run trust model, but conflicting, dirty, 13+ unresolved review findings, and overlaps #631. Rejected for this ticket.
- **Environment-only release patch without tag guard:** simpler, but a writable actor could tag a non-main or stale commit and deploy it. Rejected.
- **WIF restriction only, leaving web on `github-deploy`:** smaller, but the public web service would keep project IAM admin and service-account admin privileges. Rejected.
- **Split dev/prod runtime accounts and split Pulumi vs CI deploy accounts now:** tighter isolation, but a larger migration with more identity and permission changes; deferred.
- **Require only a tag ref for WIF, not the production environment claim:** simpler, but old tag workflows and old release re-runs would bypass the new approval gate. Rejected.
- **Remove `ci.yml` deploy-target dispatch:** fewer paths, but loses a useful recovery/force-redeploy path; main-ref guard is enough.
- **Protect `deploy-infra.yml` with another environment:** more approval friction for dev infrastructure; main-ref guard plus WIF constraints are enough for this pass.
- **Mutate the existing Firestore IAM account through gcloud:** violates the repo rule that all GCP infrastructure changes go through Pulumi. Rejected in favor of a Pulumi-managed CI Firestore SA plus operator key material.
- **Replace Firestore key with WIF now and delete the secret:** stronger end state, but overlaps #631's workflow changes and needs a new CI identity; deferred follow-up.
- **Apply only documentation without live settings changes:** would not satisfy the ticket or protect production; rejected.

## Repo facts

- Live GitHub state on 2026-12-30: `gh api /repos/cdierkens/pokedojo/rulesets` returns `[]`; environments list is `['copilot']`; `main` branch protection requires only `Success`; repo is public with 0 forks.
- `.github/workflows/release.yml:3-6` triggers on `v*` tag pushes. Jobs `typecheck`, `lint`, and `unit-test` are `:13-52`. `deploy-web` is `:54-84`, runs on `ubuntu-latest`, uses `vars.WIF_PROVIDER` and `vars.WIF_SERVICE_ACCOUNT`, has no `environment:` declaration, and updates `pokedojo-web-prod`.
- `.github/workflows/ci.yml:8-19` declares `workflow_dispatch` input `deploy_target`. `deploy-infra` is `:176-221` (WIF plus `secrets.PULUMI_CONFIG_PASSPHRASE`, `pulumi up --yes --stack dev`); `deploy-web` is `:223-259` (`pokedojo-web-dev`); `deploy-ingest` is `:261-292` (`pokedojo-ingest`).
- `.github/workflows/deploy-infra.yml:3-4,10-48` is dispatch-only and uses WIF plus `PULUMI_CONFIG_PASSPHRASE`.
- `.github/workflows/ci.yml:71-92,110-146` uses `secrets.FIRESTORE_SERVICE_ACCOUNT_KEY_B64` for `set-catalog-check` and `e2e-test`. #631 owns moving those workflows off PR triggers; this ticket only rotates/scopes the key.
- `.agents/skills/infrastructure-changes/SKILL.md` requires all Cloud Run, scheduler, queue, IAM, and GCP resource changes to go through Pulumi; gcloud is allowed for read-only operations only. Operator key material and GitHub secret updates are the secret-material exception; IAM accounts and bindings must stay in Pulumi.
- `infra/cicd.ts:47-66` creates the WIF pool and provider. Mappings are only `google.subject` and `attribute.repository`; `attributeCondition` is only `attribute.repository == "cdierkens/pokedojo"`.
- `infra/cicd.ts:69-204` creates `github-deploy` with project roles including `roles/run.admin`, `roles/artifactregistry.admin`, `roles/cloudscheduler.admin`, `roles/cloudtasks.admin`, `roles/bigquery.admin`, `roles/datastore.owner`, `roles/firebaseauth.admin`, `roles/firebaserules.admin`, `roles/iam.serviceAccountAdmin`, `roles/resourcemanager.projectIamAdmin`, `roles/storage.admin`, and bucket objectAdmin on Pulumi state. It does **not** currently grant `roles/iam.workloadIdentityPoolAdmin` or `roles/iam.roleAdmin`, which are required to update the WIF provider and create the custom session-cookie role in Pulumi; the plan adds explicit Pulumi-managed bindings for both and sequences them before the resources that need them.
- `infra/cicd.ts:199-204` binds `principalSet://iam.googleapis.com/.../attribute.repository/cdierkens/pokedojo` to `roles/iam.workloadIdentityUser` on `github-deploy`.
- `infra/web.ts:27-49,61-69` creates both web Cloud Run services with `serviceAccount: deploySaEmail` and grants bucket objectViewer on the embeddings bucket to `deploySa`. There is no separate web runtime SA.
- `apps/web/app/lib/auth/identity.server.ts:91-118` uses Firebase Admin `createSessionCookie` and local `verifySessionCookie`; `packages/db/src/embeddings/embedding-index.ts:127-145` downloads the embeddings blob from GCS. Firestore reads and writes go through `@pokedojo/db` and the Admin SDK. `packages/db/src/queries/card-function-search-live.ts:199-233` calls the Gemini parser and `vertex.embedText` through Vertex AI, and `apps/web/package.json` includes `@opentelemetry-cloud-trace-exporter` for Cloud Run tracing.
- `infra/ingest.ts:201-207,283-295` already shows the repo pattern of a dedicated runtime SA (`ingest-worker`) separate from `github-deploy`, with deploy SA granted `iam.serviceAccountUser` to act as it.
- `scripts/release.sh:7-29` derives or accepts a tag, runs `git tag "$TAG"` and `git push origin "$TAG"` against current `HEAD`. `docs/agents/release.md:12-34` documents the three release paths and the explicit `<main-sha>` tag command. `.agents/skills/checking-deploy-status/SKILL.md:22-29` tells operators to run `pnpm release patch`. Issue #591 records the mismatch.
- `docs/infrastructure.md:32-70` documents only a subset of the deploy SA roles and says Pulumi uses WIF, but not the WIF ref condition, web runtime SA, or Firestore key service account. It needs updating to match the new state.
- Baseline checks in the worktree on 2026-12-30: `pnpm lint` 9 tasks passed (cached), `pnpm typecheck` 11 tasks passed (cached), `pnpm test` 11 tasks passed (cached). `actionlint`, `shellcheck`, `pulumi`, and `gcloud` are installed on PATH. `bash scripts/doctor.sh` from the workspace reports missing `CLOUDSDK_CONFIG`, `GOOGLE_APPLICATION_CREDENTIALS`, `CLAUDE_CONFIG_DIR`, `NPM_CONFIG_USERCONFIG`, and `GIT_AUTHOR_EMAIL`, no ADC, and project `riseworksprod`; live GCP commands and Pulumi preview/up need an operator shell with the pokedojo profile loaded.
- Existing `#604` and `#602` are open, conflicting/dirty against base `7b306101`; #591 is open P2, #631 is the selected fork-safe CI ticket, and #605 is claimed for this plan.
- Live IAM read on 2026-12-31 with the pokedojo operator profile: `github-deploy` has baseline project roles but lacks `roles/iam.workloadIdentityPoolAdmin` and `roles/iam.roleAdmin`; `web-runtime` and `github-ci-firestore` service accounts do not exist; the WIF provider maps only `google.subject` and `attribute.repository` and its condition is repository-only (no `production` environment requirement). This confirms the Phase A/B/C sequencing is needed.
- Security rotation completed on 2026-12-31 via PR #639: the exposed Pulumi passphrase literal was removed from `docs/infrastructure.md`, the stack passphrase and all four provider credentials were rotated and deployed through main CI, the old YouTube key was deleted, and the old MailerSend token and Google OAuth client secret were revoked. The live stack now rejects the old passphrase; the old passphrase remains only in public git history.
- Freeze breach recorded 2026-12-31: tag `v0.22.1` at `f9f1b775` triggered release run 53001046732 at 16:37:38Z after ruleset 30985572 and production environment creation at 16:26:27Z; the old Release workflow lacked the environment gate/guard and deployed `pokedojo-web-prod` without approval. The ruleset `bypass_actors` was emptied and the Release workflow disabled after the breach to enforce the freeze; transition uses the Phase B order: positive and branch-only negative checks first, restore RepositoryRole 5 bypass, throwaway-tag negative test, then freeze lift/workflow re-enable.

## Planning lenses

- **Lenses:** None. The work changes GitHub workflows, Pulumi/IAM configuration, a shell release script, and operator docs; it has no UI, API contract, or data schema/migration surface.

## Slices

### Slice 1: Apply protected repository release settings first

- **Value:** The repository has an active `v*` tag ruleset and a protected `production` environment before any workflow starts referencing it, so GitHub cannot auto-create an unprotected environment on the first release run.
- **Scope:** Live GitHub repository settings applied through `gh api`; documentation updates in `docs/agents/release.md`; no application code.
- **Behavior and failure paths:**
  - Create and verify an active tag ruleset targeting `refs/tags/v*` with `creation`, `update`, and `deletion` restrictions. Outside the freeze bypass is limited to the repository admin role; while the freeze is active, remove `bypass_actors` so no `v*` tag can be pushed and disable the Release workflow to block pre-patch reruns. Transition follows the Phase B order: run positive checks and the branch-only negative workflow first while bypass/workflow controls remain active, restore RepositoryRole 5 bypass, run the throwaway-tag negative test, delete the tag/branch, then after tag check/freeze lift re-enable the workflow.
  - Create and verify the `production` environment with required reviewer `cdierkens`, `can_admins_bypass: false`, `prevent_self_review: false`, and a deployment policy allowing `v*` tags only.
  - Apply an explicit release freeze: from the moment the tag ruleset is active until the restricted WIF condition is live and its positive `workflow_dispatch`-from-`main` dev deploy check plus negative no-environment branch/tag tests pass, do not push any `v*` tag or re-run any pre-patch Release workflow run. Do not push even non-`vX.Y.Z` `v*` tags while the old `main` Release workflow is still in place, because it triggers on `v*` and lacks the `production` environment gate. The only exception is the temporary throwaway test tag for the negative WIF test: it must point at a throwaway branch commit with `.github/workflows/release.yml` removed, never at `main`, a real release commit, or any commit containing a Release workflow; pre-check that no `release.yml` workflow exists on that commit and that no Release run starts, and delete the tag and branch immediately after the test.
  - Document both settings, the freeze and its single test-tag exception, and recovery steps in `docs/agents/release.md`: how to inspect them, how to temporarily disable a broken ruleset, and how to update reviewers.
  - Block further release work if either setting cannot be verified; do not merge a workflow that declares `environment: production` until the protected environment exists.
- **Acceptance criteria:** `gh api` shows the active tag ruleset and protected `production` environment with expected reviewer, `can_admins_bypass: false`, and `prevent_self_review: false`; `gh api /repos/cdierkens/pokedojo/environments/production/deployment-branch-policies` shows the custom `v*` tag policy; docs list inspection, recovery, and freeze instructions; no new `v*` release tag or legacy release rerun occurs during the freeze except the documented throwaway test tag.
- **Verification:** `gh api /repos/cdierkens/pokedojo/rulesets` returns the active ruleset targeting `refs/tags/v*` and shows the freeze bypass state (`bypass_actors: []`, `current_user_can_bypass: never`); `gh workflow list --all` shows Release (Production) `disabled_manually` during freeze; `gh api /repos/cdierkens/pokedojo/environments/production` shows required reviewer, `can_admins_bypass: false`, `prevent_self_review: false`, and deployment branch policy flags; `gh api /repos/cdierkens/pokedojo/environments/production/deployment-branch-policies` asserts the exact `v*` tag pattern; docs commands reproduce those JSON fields; `gh run list --workflow=release.yml` shows no release run during the freeze before Phase B.
- **Docs updates:** `docs/agents/release.md` release settings, approval, inspection, recovery, and the pre-WIF release freeze.
- **Depends on:** None.
- **Rollback or stop:** Disable or remove the ruleset/environment through `gh api` if they block a legitimate release; record the change. Stop if the repository owner cannot configure environments or rulesets.

### Slice 2: Guard the release workflow and make `pnpm release` safe

- **Value:** Production release jobs require the already-protected `production` environment, only deploy a valid version tag from `main`, and the release command can no longer tag a stale or feature-worktree commit.
- **Scope:** `.github/workflows/release.yml`, `.github/workflows/ci.yml`, `.github/workflows/deploy-infra.yml`, new `scripts/release-guard.sh`, `scripts/release.sh`, `docs/agents/release.md`, `.agents/skills/checking-deploy-status/SKILL.md`, and focused script tests under `scripts/`.
- **Behavior and failure paths:**
  - `release.yml` `deploy-web` declares `environment: production`; checkout fetches history; a pre-auth step calls `scripts/release-guard.sh` before `google-github-actions/auth`. The guard rejects malformed or non-`vX.Y.Z` tags and tags whose commit is not an ancestor of freshly fetched `origin/main`. A failed fetch or unresolvable `origin/main` fails closed with a nonzero exit, never skips the ancestry check. Failure exits before WIF auth.
  - `ci.yml` deploy jobs and `deploy-infra.yml` run only when `github.ref == 'refs/heads/main'`; dispatch from another ref skips deploy work before any auth step.
  - `scripts/release.sh` requires current branch `main`, a clean working tree, a successful fetch of `origin/main`, and `HEAD == origin/main`; rejects existing local or remote tags; accepts `vX.Y.Z` or `patch|minor|major` (default `patch`), ignores arbitrary non-semver tags with a `--match 'v[0-9]*.[0-9]*.[0-9]*'` filter and fails closed on an invalid latest tag, and rejects invalid arguments with usage. It tags the verified SHA and pushes only that tag. Errors explain the failed precondition.
  - `docs/agents/release.md` and `.agents/skills/checking-deploy-status/SKILL.md` agree that `pnpm release` is the canonical path and that the explicit `git tag vX.Y.Z <main-sha> && git push origin vX.Y.Z` fallback requires the same clean main/merged-main conditions. Update the production rollback docs so they stop recommending a rerun of an old tag workflow; rollback uses an operator image update or a forward-fix release on `main`.
- **Acceptance criteria:** Workflow files validate and guards appear before WIF auth; `release-guard.sh` tests cover a malformed tag, a strict ancestor tag, a non-ancestor tag, a true second-clone refreshed `origin/main`, a valid tag with no tag creation, and a failed fetch or missing `origin/main` that must fail closed; `release.sh` tests cover non-main branch, dirty tree, stale main, failed fetch, existing tag, default patch only with no argument, invalid arguments/tags including empty and extra arguments, invalid latest matching tag fail-closed, arbitrary non-release tags ignored, valid clean main path with a local bare remote, and error messages; docs and skill show the same command and preconditions; #591 can close after this slice lands.
- **Verification:** `actionlint` on changed workflows; `bash -n` and `shellcheck` on changed shell scripts; targeted script tests for `release-guard.sh` and `release.sh`; `pnpm lint && pnpm typecheck && pnpm test`; inspect YAML for `environment: production`, guard step order before auth, and main-ref job guards. After merge, create a temporary non-main branch and run `gh workflow run ci.yml --ref <temp-branch> -f deploy_target=web` and `gh workflow run deploy-infra.yml --ref <temp-branch>`; verify the deploy jobs are skipped and no `google-github-actions/auth` step ran, then delete the branch. Keep the release freeze until the restricted WIF condition is live and its positive `workflow_dispatch`-from-`main` dev deploy check and negative WIF tests pass (Phase B).
- **Docs updates:** Release command, release paths, main-only dispatch, environment approval expectations, and rollback guidance in `docs/agents/release.md`; checking-deploy-status skill command block.
- **Depends on:** Slice 1 (protected environment must exist before `release.yml` declares it).
- **Rollback or stop:** Revert workflow, script, and docs commits only before the restricted WIF condition is live. After WIF restriction, do not revert Slice 2 alone: restoring a release workflow without `environment: production` while WIF requires that claim breaks tag deploys. Revert Slice 2 only together with a WIF rollback and reinstated release freeze, or restore the environment gate first. Stop if release-script or guard tests cannot run reliably without network or a real remote tag push, if the protected environment from Slice 1 is absent, or if the non-main dispatch check reaches an auth step instead of skipping.

### Slice 3+4 (combined): Restrict WIF, split the web runtime identity, and provision and rotate the CI Firestore identity

**Value:** WIF rejects PR, non-main branch, non-release tag, and legacy no-environment tag tokens; the public web service no longer runs with project IAM admin privileges; and `FIRESTORE_SERVICE_ACCOUNT_KEY_B64` belongs to a Pulumi-managed, least-privilege CI Firestore service account whose old key material is revoked after a verified rotation.

**Combined scope:** `infra/cicd.ts`, `infra/web.ts`, `infra/index.ts`, `docs/infrastructure.md`, operator key-material and GitHub secret steps. No workflow trigger changes.

**Apply structure:** Slices 3 and 4 are combined at plan scope, but the changes land in three sequential `main` merges/applies so IAM changes propagate before consumers use them. Do not merge a single branch containing all phases as one change.

#### Phase A: Prep apply

- **Scope:** grant `github-deploy` explicit Pulumi-managed project bindings for `roles/iam.workloadIdentityPoolAdmin` (`deploy-sa-workload-identity-admin`) and `roles/iam.roleAdmin` (`deploy-sa-role-admin`); create `web-runtime` SA with project roles `roles/datastore.user`, `roles/aiplatform.user`, and `roles/cloudtrace.agent`; add a new `roles/storage.objectViewer` binding on the card embeddings bucket for `web-runtime` while keeping the existing `github-deploy` bucket binding and keeping both Cloud Run services on `github-deploy`; create `github-ci-firestore` SA with `roles/datastore.user` and output `ciFirestoreServiceAccount`; return the new SA objects from `createCiCd` as needed. Do not change WIF mappings/condition, do not create the custom session-cookie role, and do not switch Cloud Run service accounts in Phase A. Remove the redundant per-SA `roles/iam.serviceAccountUser` binding for `web-runtime`: `github-deploy` already has project-level `roles/iam.serviceAccountUser`, which covers actAs; document one source of truth.
- **Verification:** pre-merge read-only `pulumi preview --stack dev` from the Phase A worktree must show only the two deploy-SA project role bindings, `web-runtime` SA and its project/bucket bindings, `github-ci-firestore` SA and its datastore binding, and the new output. Stop on unrelated or destructive changes. Merge Phase A, confirm the merge-push CI `deploy-infra` succeeds and matches the reviewed preview, and record the run URL. Confirm live IAM has the new roles and bindings; wait for IAM propagation.
- **Depends on:** Slices 1 and 2.
- **Rollback or stop:** if preview or apply fails or shows unintended changes, stop. Revert through a normal main merge and CI apply; do not run `pulumi up` from a feature branch.

#### Key rotation after Phase A

- **Scope:** once `github-ci-firestore` exists and IAM has propagated: precondition is that the old key owner and key id are already recorded in the operator secret store/docs; if not, identify them read-only from the operator secret store (`client_email`, `private_key_id`) or enumerate user-managed keys across project service accounts, treating enumeration as candidate-only unless a single unambiguous old owner/key is found, and stop if it cannot be established. Do not plan to copy the current `FIRESTORE_SERVICE_ACCOUNT_KEY_B64` from GitHub because GitHub secrets cannot be read back; if no prior secret value or old key JSON is stored in the operator secret store, rollback is creating a replacement key on the recorded old owner. Create a new key for `github-ci-firestore`, base64-encode it, update the GitHub secret without printing it, run manual CI (`gh workflow run ci.yml -f deploy_target=none`) and confirm `set-catalog-check` and E2E pass; delete the old key and confirm keys list no longer shows it and no other user-managed keys remain on the old owner; review and delete the legacy `FIRESTORE_SERVICE_ACCOUNT_KEY` GitHub secret after confirming no workflow consumes it. Record old/new owner emails and key ids in `docs/infrastructure.md`.
- **Verification:** `gcloud iam service-accounts keys list` confirms old key removed; `gh secret list` shows the secret name; manual CI run succeeds. Stop before Phase B if manual CI fails or old key cannot be revoked.
- **Depends on:** Phase A.
- **Rollback or stop:** restore the preserved previous secret value and keep the old key active if manual CI fails, then diagnose. Do not delete the old key until the new key passes. Revert Pulumi resources only through a normal main merge and CI apply.

#### Phase B: WIF condition and web session-cookie role apply

- **Scope:** update WIF provider mappings to `google.subject: assertion.sub`, `attribute.repository: assertion.repository`, `attribute.ref: assertion.ref`, `attribute.ref_type: assertion.ref_type`, `attribute.event_name: assertion.event_name`, and `attribute.environment: assertion.environment`; set `attributeCondition` to repository `cdierkens/pokedojo` and only: `push` with `refs/heads/main`; `push` with `ref_type == tag`, `ref` starting `refs/tags/v`, and `environment == "production"`; or `workflow_dispatch` with `refs/heads/main`. Create custom project role `pokedojoWebSession` (`projects/<project>/roles/pokedojoWebSession`) with `firebaseauth.users.createSession` and bind it to `web-runtime`. Keep both Cloud Run services on `github-deploy` in Phase B.
- **Verification:** pre-merge read-only `pulumi preview --stack dev` from the Phase B worktree must show only the WIF provider mapping/condition update and the custom role/binding (and any semantically equal dashboard refresh) with no Cloud Run service-account changes. Merge Phase B; its merge-push CI `deploy-infra` authenticates under the existing provider condition before the update applies; confirm the apply succeeds and matches the preview, record the run URL. Verify live WIF mappings and condition with `gcloud iam workload-identity-pools providers describe`. Run positive WIF checks (`gh workflow run deploy-infra.yml --ref main`, `gh workflow run ci.yml --ref main -f deploy_target=web`) and confirm auth succeeds and dev deploy succeeds. Run negative WIF checks in two stages while ruleset bypass is empty and Release workflow is disabled: create temporary branch from current `main`, remove `.github/workflows/release.yml` from throwaway commit, add only throwaway `on: push` branch/tag workflow with `permissions: id-token: write` and no environment; push only the branch, confirm throwaway branch run fails at auth with provider-condition denial and no `release.yml` run triggers. Then restore RepositoryRole 5 admin bypass via the documented ruleset PUT payload, verify it, confirm throwaway commit has no `release.yml` and no Release run exists, push temporary non-release `v*` tag to same commit, confirm only throwaway tag run triggers, fails at provider-condition denial, and no `release.yml` run starts; delete tag/branch. If any production release run triggers or auth succeeds, stop, clear bypass, disable workflow, revert WIF, reinstate freeze. After tag check passes, re-enable Release workflow and keep bypass for freeze lift. Wait for custom-role binding propagation before Phase C.
- **Depends on:** Phase A and key rotation.
- **Rollback or stop:** if the WIF condition denies main CI after Phase B applies, use the break-glass recovery path: clear ruleset `bypass_actors` and verify `current_user_can_bypass: never`, disable `release.yml` with `gh workflow disable release.yml`, verify no new Release run starts, merge a revert of the WIF provider change to `main` (PR merge itself does not need WIF), then from a clean `main` checkout in a `doctor.sh`-passing operator shell with the pokedojo profile run `pulumi up --yes --stack dev` using operator credentials to apply the revert without WIF; keep the release freeze and both controls until an environment-claim-aware WIF condition is applied and its negative tests pass. Do not mutate WIF or IAM through gcloud. Stop if preview shows unrelated/destructive changes or if WIF tests cannot be run.

#### Phase C: Web runtime cutover apply

- **Scope:** in `infra/web.ts`, set both `pokedojo-web-dev` and `pokedojo-web-prod` Cloud Run template `serviceAccount` to `web-runtime`, and remove the old `github-deploy` embeddings bucket binding after the new runtime binding and all runtime roles (including the custom session-cookie binding) exist and have propagated. No WIF, deploy-SA, or other IAM changes in Phase C.
- **Verification:** pre-merge read-only `pulumi preview --stack dev` from the Phase C worktree must show only the two Cloud Run service-account changes and removal of the old deploy-SA bucket binding, with no image changes. Merge Phase C; confirm its merge-push CI `deploy-infra` authenticates under the new WIF push-main condition and applies the previewed change; record run URL. Verify `gcloud run services describe` shows both web services run as `web-runtime`; smoke dev `/auth/session` anonymous exchange and signed-in session bootstrap (signed-in ID token or test account, accepted session cookie), Workshop read/write for guest and signed-in, `/toolbelt/card-search` with a free-text query that exercises parser plus embeddings (not fallback), and check Cloud Run logs/Cloud Trace for permission errors. Confirm runtime SA roles remain the minimum: no IAM admin, Cloud Run admin, Artifact Registry, BigQuery admin, or Pulumi state access.
- **Depends on:** Phase B positive/negative WIF checks and custom-role IAM propagation.
- **Rollback or stop:** if runtime smoke fails, revert Phase C through a normal main merge + CI apply (services back to `github-deploy`) while keeping restricted WIF and runtime identity intact; add only proven minimum missing role and retry. Do not revert the WIF condition as part of a smoke rollback. Stop if preview shows unrelated/destructive changes or if smoke reveals missing permissions not covered by the minimum role list.

### Slice 5: Exercise the approval-gated production release

- **Value:** One real production release proves the tag guard, environment approval, WIF restriction, runtime identity, and deployed image all work together.
- **Scope:** Post-merge operator release and verification; documentation follow-up in `docs/agents/release.md` or the ticket report if any step behaves differently. No new feature code.
- **Behavior and failure paths:**
  - After Slices 1 through 3+4 (Phases A through C) merge and apply, run `pnpm release patch` (or the agreed next version) from a clean `main` equal to freshly fetched `origin/main`.
  - Confirm the release run waits at the `production` environment gate before GCP authentication. Approve as `cdierkens`; confirm the release deploys the tagged SHA, the image tag matches the release tag, and the tagged commit matches `origin/main`.
  - Smoke `/`, `/release-notes`, `/newsletter`, `/toolbelt/card-search`, and `/auth/session`; inspect Cloud Run logs for runtime permission errors.
  - If approval is impossible because the sole owner cannot self-approve, stop and decide the reviewer configuration rather than weakening protection.
- **Acceptance criteria:** The real release pauses for approval, proceeds after approval, deploys the intended image tag and SHA, and leaves the site healthy; no production deploy occurs before approval; docs match observed behavior.
- **Verification:** `gh run list --workflow=release.yml --limit=1` shows waiting for approval then success; `gh run view` shows environment approval; `gcloud run services describe pokedojo-web-prod` image matches the release tag; `git rev-parse <tag>` matches `origin/main` at tag time; live route smoke checks pass.
- **Docs updates:** Confirm `docs/agents/release.md` approval and rollback steps match observed behavior; add any operator note discovered during the run.
- **Depends on:** Slices 1 and 2 plus combined Slice 3+4 Phases A through C merged and applied, including the key rotation after Phase A, Phase B's post-merge positive `workflow_dispatch`-from-`main` dev deploy and negative WIF tests, the end of the release freeze, and Phase C's push-to-main deploy-infra WIF check and runtime smoke succeeding. Production web runtime and deploy confirmation happens in this slice.
- **Rollback or stop:** If the release fails after approval, revert production to the previous image with the documented operator command or cut a forward-fix release from `main`; do not rerun legacy tag workflows. If any negative check fails before release, stop and fix before tagging.

## Risks and stop points

- **Operator identity boundary.** Use the pokedojo operator profile (`doctor.sh` passing) for live GCP/Pulumi work. The default gcloud config points at `riseworksprod` and the default local Pulumi backend points at `gs://bos-pulumi-state-bucket`; always verify `doctor.sh`, project `pokemon-496719`, and Pulumi backend `gs://pokedojo-pulumi-state-pokemon-496719` before preview/apply. Stop rather than running under the wrong identity.
- **Unprotected environment rollout window.** Slice 1 must complete and be verified before Slice 2 merges `release.yml` with `environment: production`; otherwise GitHub auto-creates an unprotected environment.
- **Release freeze window.** From Slice 1 until the restricted WIF condition is live and its positive `workflow_dispatch`-from-`main` dev deploy check and negative WIF tests pass, the old `main` Release workflow triggers on any `v*` tag without an environment gate. During the freeze, enforce both controls: ruleset `bypass_actors: []` with `current_user_can_bypass: never` and `release.yml` workflow disabled (`disabled_manually`) so pre-patch runs cannot be rerun. No `v*` tag pushes of any kind or legacy release reruns are allowed in that window; the temporary throwaway-branch test tag documented in Phase B is allowed only after Phase B positive and branch-negative checks, after restoring RepositoryRole 5 bypass, and only on a commit with `.github/workflows/release.yml` removed after confirming no Release run; record the breach and exception in release docs and verify no unintended release run occurred.
- **Rollback coupling and break-glass.** Reverting the WIF condition reopens legacy no-environment tag deploys, so reinstate the release freeze immediately (clear ruleset bypass_actors, verify `current_user_can_bypass: never`, disable Release workflow, verify no new Release run) and block all `v*` tags until an environment-claim-aware condition is restored and verified. Reverting Slice 2 after WIF is restricted removes the production environment gate and breaks tag deploys, so revert it only with a WIF rollback and freeze or after restoring the gate. If the restricted WIF condition denies main CI, clear bypass/disable workflow, merge the WIF revert to `main` (PR merge does not require WIF), then apply it from a clean `main` checkout with the pokedojo operator profile via `pulumi up --yes --stack dev`; keep the freeze and controls until the fixed condition passes negative tests. Record this in `docs/agents/release.md`.
- **Legacy release bypass.** WIF tag auth requires `environment == "production"`, so old tag workflows and old release re-runs without the environment claim are rejected. Update rollback docs and verify the negative path with a throwaway no-environment workflow before trusting the gate.
- **Pulumi IAM prerequisite gaps.** Live IAM on 2026-12-31 confirms `github-deploy` lacks `roles/iam.workloadIdentityPoolAdmin` and `roles/iam.roleAdmin`, so Phase A grants both in Pulumi and waits for propagation before Phase B uses them. Do not grant them out of band with gcloud.
- **Pulumi apply order.** Run a read-only preview for each phase branch, merge that phase and let the merge-push CI `deploy-infra` apply it, wait for IAM propagation where required, and only then start the next phase. Do not run `pulumi up` from a feature branch or dispatch main before the phase code is merged. Phase A must not include WIF/custom-role/service-switch changes; Phase B must not include service-switch changes; Phase C must not include WIF/custom-role changes.
- **Pulumi diff surprises.** WIF condition changes can break real workflow token exchange if claims differ from assumptions; preview and controlled positive (`workflow_dispatch` from main, dev deploy) and negative (non-main branch and no-environment tag) workflow runs are required before lifting the freeze, plus Phase C's merge-push push-main check. Use the break-glass operator recovery path if WIF denies main CI; otherwise revert Pulumi if workflows cannot authenticate.
- **Runtime SA permission gaps.** Missing Firestore, session-cookie, embeddings, Vertex AI, or Cloud Trace roles will show up as runtime errors; Card Search fallback can mask Vertex failures, so verify a free-text query actually exercises parser and embeddings. Do not fall back to `github-deploy` for convenience; add only the proven minimum role or stop and decide.
- **Single-owner environment approval.** If GitHub does not allow the sole repository owner to approve their own environment deployment, stop and decide whether to add a second reviewer or use a different protection mechanism.
- **Tag ruleset bypass mistake.** If admin bypass is misconfigured, release tag pushes fail. Verify ruleset bypass before the real tag release and know how to disable it.
- **Firestore key rotation breaks CI.** Keep the old key until the new key passes a manual CI run; restore the previous secret if needed. Service account and role changes must stay in Pulumi, not gcloud.
- **Overlap with #631.** #631 edits `ci.yml` and the Firestore-backed workflows; this plan does not change their triggers. If #631 lands first, re-check the current secret consumers and manual CI command before the key rotation/Phase B and Slice 5.
- **Residual deploy SA risk.** `github-deploy` remains broad because Pulumi manages project IAM; this is documented and deferred rather than silently accepted.
- **Live GCP audit.** Read-only inspection on 2026-12-31 with the pokedojo operator profile confirmed deploy SA roles, missing new service accounts, and the current repository-only WIF maps/condition. The current Firestore key owner and key id are still captured during the key rotation after Phase A; stop if they cannot be identified or revoked.

## Open questions

None. The product and scope decisions are settled. The remaining items are implementation-time verification facts: which service account owns the Firestore key, exact minimum runtime roles, and whether GitHub allows the single owner to approve an environment deployment.
