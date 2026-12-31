---
title: Make PR CI secret-free for forks and move trusted checks off PR triggers
status: superseded
date: 2026-12-31
---

# Make PR CI secret-free for forks and move trusted checks off PR triggers

## Ticket

- Ticket: https://github.com/cdierkens/pokedojo/issues/631
- Worktree branch: `ci/631-fork-safe-pr-ci`
- Worktree path: `.worktrees/ci-631-fork-safe-pr-ci`
- Problem: PokeDojo is public, but `.github/workflows/ci.yml` triggers on `pull_request` and its `set-catalog-check` and `e2e-test` jobs decode `secrets.FIRESTORE_SERVICE_ACCOUNT_KEY_B64`. GitHub does not pass repository secrets to pull request workflows from forks, so outside PRs cannot pass the required `Success` check. Secret handling also stays attached to PR-triggered workflow code. PR #602 is cost-only work made obsolete by public-repo Actions minutes, and PR #604 is stale, conflicting, and mixes fork-safe CI with release-gate hardening. The live #605 replacement for #604's release gate is itself blocked in review pending human security action, so closing #604 requires explicit human acceptance of that pending replacement.
- Intended outcome: PR CI runs without repository secrets; PR E2E and database integration coverage stay emulator-only; real-dev content E2E moves to main pushes; catalog drift moves to a scheduled workflow; main pushes and manual deploys keep their existing checks and deploy behavior; `Success` remains the required branch-protection check for PRs; #602 and #604 are closed as superseded with disposition recorded and accepted drop rationale.
- Done criteria: PR workflow files contain no `secrets.` references; the `pull_request` workflow runs typecheck, lint, unit tests, emulator database integration, web emulator tests, and emulator workshop Playwright E2E with a `Success` gate; main pushes and manual deploy dispatch run trusted checks including real-dev content E2E and deploy jobs with existing gating; a scheduled workflow runs catalog drift with Firestore credentials; structural workflow guard tests and controlled verification confirm boundaries; a fork PR or recorded human acceptance confirms `Success` can pass without secrets; main/scheduled checks still run; #602 and #604 close with disposition mapping; #591 release script/docs work and #605 production settings stay coordinated and untouched except workflow-name references.

## Scope and non-goals

In scope:

- Atomically split the single `.github/workflows/ci.yml` into three workflows in one change:
  - `.github/workflows/ci.yml`: `pull_request` workflow, secret-free, with typecheck, lint, unit tests, emulator-only E2E and database integration, and `Success` gate.
  - `.github/workflows/main.yml`: `push` main plus `workflow_dispatch` with `deploy_target`, with trusted checks including real-dev content E2E, change detection, deploy jobs with existing conditions, and success gate.
  - `.github/workflows/scheduled-checks.yml`: scheduled Firestore-backed `set-catalog-check` job.
- Add a committed workflow-boundary regression test in `scripts/lib/workflow-boundaries.test.ts` that asserts the PR workflow has no secret references and only the PR trigger, the trusted workflows carry expected triggers and secret-backed jobs, and secret-backed workflows have no PR trigger.
- Update direct workflow-name references in `docs/agents/release.md` (lines 5 and 14), `.agents/skills/checking-deploy-status/SKILL.md` (lines 10, 13, 19), and `docs/INDEX.md` (line 92) so docs match the split without changing release command/tag guidance owned by #591/#605.
- Close PR #602 and PR #604 as superseded with comments mapping every change group to a disposition; record the accepted drop rationale for #604's main-defined release gate.

Non-goals:

- Changing `scripts/release.sh`, release tag policy, `release.yml` release gate semantics, or the release contract content owned by #591/#605.
- Production environment protection, tag rulesets, deploy credential scoping, WIF/IAM, Firestore key rotation, or other manual production settings owned by #605.
- Caching or Actions-minute reduction work from #602; public repository Actions minutes are free.
- Restoring repository secrets to any forkable PR workflow or moving deploy credentials into PR jobs.
- Adding build/smoke jobs to PR CI, which belongs to #622.
- Changing emulator coverage contents, Playwright specs, seed logic, `pnpm ops set-catalog` behavior, or deploy gating conditions.
- Preserving #604's main-defined `workflow_run` release gate; that group is dropped relying on #605's planned release protection, which is not yet complete and is currently blocked in review, subject to explicit human acceptance at plan approval.

## Behavior and systems model

Actors and triggers:

- Fork contributor or maintainer opens a pull request against `main`. GitHub runs `.github/workflows/ci.yml` from the PR. No job in this workflow references `secrets.*` or any deployment credential. Same-repo PRs and fork PRs execute the same jobs.
- The PR workflow jobs and gate:
  - `Type Check`: install, `pnpm typecheck`.
  - `Lint`: install, `pnpm ops scan-contexts`, `pnpm lint`.
  - `Unit Tests`: install, `pnpm test -- --filter='!web'`, `pnpm --filter web test:coverage`.
  - `E2E Tests`: install, Playwright Chromium, Java 21, Firebase emulator download; run Firestore decode-policy integration tests under emulators, web emulator tests under emulators, and workshop Playwright E2E under emulators with `POKEDOJO_ENV=dev`. No Firestore credential setup, no dev seeding, no real-dev content E2E.
  - `Success`: required branch-protection context. Fails unless typecheck, lint, unit-test, and e2e-test are all success.
- Merging to `main` or dispatching the manual deploy workflow runs `.github/workflows/main.yml`:
  - Trusted checks: typecheck, lint, unit-test, e2e-test with real-dev content E2E enabled, using `secrets.FIRESTORE_SERVICE_ACCOUNT_KEY_B64` to seed dev Firestore and run content Playwright E2E.
  - Change detection and deploy jobs: `deploy-infra`, `deploy-web`, `deploy-ingest` with existing conditions, vars, and WIF auth; `workflow_dispatch` keeps `deploy_target` choices `none`, `all`, `infra`, `web`, `ingest`.
  - Existing deploy gating is preserved exactly from current `ci.yml`: `deploy-infra` needs typecheck/lint/unit-test/detect-changes and does not require `e2e-test`; `deploy-ingest` needs typecheck/lint/unit-test/detect-changes/deploy-infra and does not require `e2e-test`; `deploy-web` needs typecheck/lint/unit-test/e2e-test/detect-changes/deploy-infra. Real-dev content E2E gates `deploy-web` only, as it does today. `Success` requires check jobs and fails if any deploy job ran and failed.
- Daily schedule runs `.github/workflows/scheduled-checks.yml` from `main`:
  - `Set Catalog Drift`: checkout default branch, install, decode Firestore credentials, `pnpm ops set-catalog --check` with `GOOGLE_APPLICATION_CREDENTIALS`, `GOOGLE_CLOUD_PROJECT`, and `FIRESTORE_DATABASE_ID`. No PR trigger. No `workflow_dispatch` so no arbitrary ref can run with the Firestore secret.
- Trigger isolation:
  - `.github/workflows/ci.yml` must contain no `pull_request_target`, no `push`, no `workflow_dispatch`, and no secret references; only `pull_request`.
  - Secret-backed jobs live only in `main.yml` (`push` main and `workflow_dispatch`) and `scheduled-checks.yml` (`schedule`).
  - Existing `deploy-infra.yml` manual workflow and `release.yml` tag workflow are unchanged.

Failure and recovery paths:

- Fork PR: all four required jobs in `ci.yml` run without secrets; real-dev content E2E is not attempted, so absent fork secrets cannot fail the PR.
- Same-repo PR: same secret-free path; no dev Firestore writes from PR CI.
- Main push: check jobs run; deploy jobs run per existing conditions; if a required check for a given deploy job fails, that deploy job does not run; main success gate fails if check or any run deploy job fails. Content E2E failure blocks web deploy but not infra/ingest deploys, matching today.
- Manual dispatch with `deploy_target: none` runs checks without deploying; other targets preserve existing conditional deploy behavior.
- Scheduled catalog drift: failure marks schedule red and surfaces stale catalog; no automatic commit or deploy. Next scheduled run retries.
- Secret-backed workflows never run from PR event; fork PR cannot read repository secrets through workflow references.

## Approach and tradeoffs

Chosen approach: atomically split `ci.yml` into a secret-free PR workflow, a trusted main/deploy workflow, and a scheduled catalog drift workflow; add a committed boundary guard test; close stale PRs with explicit disposition mapping.

Why it fits:

- A workflow triggered only by `pull_request` with no secret references structurally cannot depend on repository secrets; fork PRs run the same checks as same-repo PRs and can pass `Success`.
- Creating the new workflows and trimming `ci.yml` in the same slice avoids a window where main pushes, deploys, or catalog drift stop working or duplicate deploys run.
- Keeping deploy job conditions identical avoids moving production/dev gating semantics in a CI-split ticket.
- Starting fresh avoids unresolved review findings and conflicts in #604 and avoids carrying cost-only caching work from #602.
- The guard test prevents secret references and PR triggers from creeping back into PR workflow.

Tradeoffs and risks:

- Duplicating check job definitions between PR and main workflows adds maintenance and runs checks again on main; bounded by copying steps verbatim and reviewing parity.
- PRs no longer see catalog drift or real-dev content E2E results before merge; caught on main push or daily schedule, which is the explicit ticket tradeoff.
- Daily catalog drift can be up to 24 hours after a Firestore catalog change; acceptable for a non-deploy-blocking check.
- Fork PR verification needs an actual fork PR; no second account exists, so structural checks plus controlled same-repo PR verification and explicit human acceptance cover manual QA unless the human opens a fork PR.
- Scheduled workflow has no manual dispatch to preserve trust boundary; first run confirmation may wait for the scheduled time in follow-up.
- Closing #604 drops its main-defined release gate relying on #605's planned release protection (tag ruleset, protected production environment, release guard, WIF conditions). #605 is not complete: live review round 1 is blocked/escalate at confidence 82 with a critical public Pulumi passphrase finding requiring immediate human rotation/security action, plus pending operator slices and a branch conflict with main #636. Human approval of this plan explicitly accepts dropping #604 while #605 remains pending; if the human does not accept that risk, Slice 2 stops and #604 stays open or a new owner ticket is opened.

## Decisions

Settled with the human on 2026-12-31:

- **Close #602 and #604 as superseded, with explicit acceptance of pending #605 reliance.** #602's cost-only caching work is obsolete on a public repo with free Actions minutes. #604's fork-safe split is replaced here; #604's main-defined release gate group is dropped relying on #605's planned release protection, which is currently blocked in review and incomplete; #591/#605 keep their release work. Plan approval confirms this drop; if #605 remains blocked and the human does not accept the risk, Slice 2 does not close #604.
- **Secret-free `pull_request` workflow with checks and `Success` gate.** Keep typecheck, lint, unit tests, emulator database integration, web emulator tests, and workshop emulator E2E; no secrets.
- **Real-dev content E2E on `push: main`.** Preserve seed dev Firestore and content Playwright E2E in the trusted main workflow.
- **Catalog drift on a schedule.** Move Firestore-backed set catalog check out of PR/main checks to a scheduled workflow.
- **Manual QA fallback.** Plan local structural checks and ask the human to record explicit acceptance if an actual controlled fork PR cannot be opened from a second account.

Recorded by the agent (routine and reversible):

- **Atomic workflow split in one slice/change.** Add `main.yml` and `scheduled-checks.yml` while rewriting `ci.yml` in the same commit so no merge state loses main CI, deploys, or catalog drift.
- **Preserve existing check/job names and deploy conditions** where jobs move unchanged; preserve `Success` required context.
- **Main workflow file name `main.yml`; scheduled workflow name `scheduled-checks.yml`.** No `workflow_dispatch` on secret-backed scheduled workflow; keep manual deploy dispatch only in `main.yml`.
- **Committed workflow boundary test** in `scripts/lib/workflow-boundaries.test.ts` using Node fs assertions like `scripts/lib/agent-docs.test.ts`; no new dependency or YAML parser.
- **Direct workflow-name doc updates** in `docs/agents/release.md`, `.agents/skills/checking-deploy-status/SKILL.md`, and `docs/INDEX.md`; release command/tag content remains for #591/#605.
- **#604 disposition mapping (each live PR file group):**
  - `ci.yml` `workflow_dispatch` with `deploy_target`: moved to `main.yml` unchanged as part of the split (replaced by #631, not dropped).
  - `ci.yml` setup job, shared `node_modules` cache/action (`.github/actions/setup-node-modules`), Playwright/Firebase emulator caches, `ubuntu-24.04` runner pin for non-E2E jobs, `.github/actions/build-web-image`, `.github/actions/build-ingest-image`, and related `docs/agents/image-cdn.md` changes: dropped as cost-only #602/caching work; baseline inline installs and docker builds stay.
  - `ci.yml` `cancel-in-progress: ${{ github.event_name == 'pull_request' }}` change: dropped; preserve baseline workflow concurrency behavior in the split.
  - `ci.yml` `detect-changes` filter expansion (`firestore.rules`, `scripts/cloud-run-images.sh`, `.nvmrc`, workspace/action paths, `.github/actions/**`), `Success` depending on `detect-changes`, and removal of `deploy_target` dispatch conditionals: dropped as #604 deploy/release hardening; preserve baseline filters, deploy conditions, and dispatch inputs in `main.yml`.
  - Shared `pulumi-up-dev` concurrency group in `ci.yml` deploy-infra and `deploy-infra.yml`, plus shared node_modules setup in `deploy-infra.yml`: dropped; `deploy-infra.yml` stays unchanged and #605 owns manual deploy/WIF coordination.
  - `release-trigger.yml` tag-push stub, `release.yml` main-defined `workflow_run` gate, `scripts/release-tag-check.sh`, `scripts/ci-success-check.sh`, `scripts/release-tags.sh`, and release-gate doc rewrites in `docs/agents/release.md` and `.agents/skills/checking-deploy-status/SKILL.md`: dropped relying on #605's planned release protection; #605 is currently blocked in review and incomplete, and plan approval explicitly accepts that drop risk before Slice 2 closes #604.
  - `scripts/release.sh` and release command/tag contract content: owned by #605/#591, not carried in #631.
  - `e2e-content.yml` and `scripts/e2e-content-check.sh`: dropped; content E2E stays as a job step in `main.yml`.
  - `set-catalog-drift.yml` and its main-push path-filtered drift trigger: replaced by `scheduled-checks.yml` daily schedule only here; main-push drift trigger dropped with the ticket choice to move catalog drift to schedule.
  - `docs/reports/review-*` artifacts from #602/#604: not carried; link closed PRs instead.

## Rejected alternatives

- **Rebase #604:** large stale conflicting PR with unresolved review findings and mixed release/cost/fork scope; fresh split is simpler and preserves the fork-safe outcome.
- **Preserve #604's main-defined release gate in #631:** expands scope into release security owned by #605/#591 and was not selected; record explicit drop instead of silently losing it.
- **Keep one workflow with conditional secret jobs on `pull_request`:** workflow file still references repository secrets and secret-bearing jobs remain attached to PR-triggered code; fails the structural secret-free requirement.
- **Move all checks to scheduled only:** slows feedback and loses main-push gating before deploy.
- **Give PR CI a read-only Firestore service account or pull secrets via OIDC:** still attaches credentials to forkable PR workflows and violates the ticket constraint.
- **Add `workflow_dispatch` to catalog drift for easy testing:** allows an arbitrary ref to be selected for a secret-backed workflow; keep schedule only and verify through structural checks plus scheduled run.
- **Split into separate slices that first remove triggers from `ci.yml`:** creates a broken main/deploy/drift window; rejected by making workflow split atomic.
- **Change deploy gating so content E2E blocks infra/ingest too:** not requested and changes deploy behavior; preserve existing conditions in this ticket.

## Repo facts

- `.github/workflows/ci.yml:3-19` triggers on `push` main, `pull_request` main, and `workflow_dispatch` with `deploy_target` input.
- `.github/workflows/ci.yml:27-69` defines `Type Check`, `Lint`, and `Unit Tests` jobs with no secrets.
- `.github/workflows/ci.yml:71-92` defines `Set Catalog Drift` on all triggers and decodes `secrets.FIRESTORE_SERVICE_ACCOUNT_KEY_B64` at lines 83-86.
- `.github/workflows/ci.yml:94-146` defines `E2E Tests` on all triggers and decodes the same secret at lines 110-113; it runs db emulator integration, web emulator tests, workshop emulator Playwright E2E, and real-dev content Playwright E2E at lines 130-146.
- `.github/workflows/ci.yml:149-174` defines `Detect Changes` only for main dispatch; `.github/workflows/ci.yml:176-292` defines deploy infra/web/ingest jobs; `.github/workflows/ci.yml:177-183` shows deploy-infra does not need e2e-test, `.github/workflows/ci.yml:224-231` shows deploy-web needs e2e-test, and `.github/workflows/ci.yml:262-269` shows deploy-ingest does not need e2e-test; `.github/workflows/ci.yml:294-320` defines `Success` gate and contains a dead `needs[job].result` loop at lines 311-313.
- `gh api repos/cdierkens/pokedojo/branches/main/protection` reports required status check context `Success` with strict false, and `enforce_admins` false.
- `gh api repos/cdierkens/pokedojo/pulls/602` at inspection: base `7b306101`, `mergeable: false`, `mergeable_state: dirty`, changed_files 6, updated 2026-12-27T16:17:44Z. `gh api .../pulls/604`: base `7b306101`, `mergeable: false`, `mergeable_state: dirty`, changed_files 26, updated 2026-12-27T16:20:57Z. `gh pr view` can report mergeable UNKNOWN while GitHub recalculates; the API `dirty` state and stale base match the ticket evidence. PR #602 files are build/setup actions, `ci.yml`, `deploy-infra.yml`, and one review report; PR #604 includes those plus `release-trigger.yml`, `release.yml`, `e2e-content.yml`, `set-catalog-drift.yml`, release scripts, docs, and review reports.
- `.github/workflows/release.yml` triggers on `v*` tag pushes and runs typecheck, lint, unit tests, and production web deploy; `.github/workflows/deploy-infra.yml` triggers only on manual dispatch.
- Issue #591 covers release script and release docs alignment with merged-main tagging. Issue #605 covers production release/deploy protection: tag ruleset, `production` environment, WIF/IAM, CI Firestore service account key rotation, release guard. As of live issue read on 2026-12-31, #605 is OPEN, labeled `ready-for-human`, `priority:P1`, `area:infra`, `blocked`, `stage:review`; its implementation is partial (code commits `adf9f9ef` and `bdf86b93` recorded in the ticket body on local branch `fix/605-release-deploy-protection`, which is not pushed to origin); branch is behind `origin/main` #636 with a `docs/agents/release.md` conflict; live Slice 1 settings applied (tag ruleset id 30985572, `production` environment with reviewer and `v*` tag policy, release freeze active); review round 1 is blocked/escalate at confidence 82 with critical public `docs/infrastructure.md:13` Pulumi passphrase exposure requiring human security rotation and plan/scope decisions; operator slices pending. Its work touches `ci.yml` deploy guards/dead-loop removal, `release.yml`, `deploy-infra.yml`, `scripts/release.sh`, infra files, and release docs. #605 non-goals explicitly exclude #604's main-defined `workflow_run` gate and fork-safe PR CI #631.
- Issue #622 is active on branch `fix/622-pr-ci-build-smoke` and owns adding production build/server smoke to PR CI and touching the `Success` gate; no #622 plan exists yet at inspection.
- `docs/agents/release.md:5` lists workflows including `ci.yml`; `:14` maps merged PR push main to CI (`ci.yml`) deploy; `.agents/skills/checking-deploy-status/SKILL.md:10,13,19` names `ci.yml` for main deploy status; `docs/INDEX.md:92` lists CI/CD at `.github/workflows/ci.yml`.
- `apps/web/playwright.config.ts:8-24` defines `workshop` and `content` projects; `content` needs real dev Firestore, `workshop` uses emulators.
- `apps/web/package.json` scripts include `test:emulator`, `test:e2e`, and `test:coverage`; `packages/db/package.json` has `test:integration` with emulator config; root `package.json` has `test`, `typecheck`, `lint`, and `ops` scripts.
- `scripts/lib/agent-docs.test.ts:1-25` shows the Node `readFileSync` static-check test style in `@pokedojo/scripts`, which runs under default `pnpm test`; no workflow tests exist at base `c1ed8f6`.

## Planning lenses

- **Lenses:** API (CI workflow trigger, permission, and secret boundaries plus branch-protection check contract). UI and Data lenses are not selected because no UI, persistence schema, or migration changes; the Firestore interaction is existing seeded/catalog CLI behavior moved between triggers.
- **Reused pieces:** existing job definitions and steps from `.github/workflows/ci.yml`; emulator runner script `scripts/with-firebase-emulators.sh`; existing `pnpm ops set-catalog --check`; branch protection context `Success`; static test style from `scripts/lib/agent-docs.test.ts`; existing release and deploy workflows left unchanged.
- **Missing shared pieces:** no reusable workflow abstraction is introduced in this ticket; duplicate check jobs in `ci.yml` and `main.yml` reuse the same steps directly, avoiding cross-workflow secret inputs and keeping changes reviewable. The new workflow-boundary regression test lives in `@pokedojo/scripts` and is mapped to Slice 1.

## Slices

### Slice 1: Atomically split workflows and add boundary guard

- **Value:** Fork and same-repo PRs run the full emulator-based check suite without repository secrets; main pushes and manual deploys keep trusted checks and existing deploy gating; catalog drift runs on schedule; one merge state has all three workflows working with no broken or duplicate deploy window.
- **Scope:** rewrite `.github/workflows/ci.yml` to `pull_request` only and secret-free with typecheck, lint, unit-test, emulator-only E2E, and simplified `Success`; add `.github/workflows/main.yml` with `push` main + `workflow_dispatch`, trusted checks including real-dev content E2E, detect-changes, deploy jobs with exact existing conditions, and success gate; add `.github/workflows/scheduled-checks.yml` with `schedule` daily `17 9 * * *` UTC and `Set Catalog Drift`; add `scripts/lib/workflow-boundaries.test.ts`; update workflow references in `docs/agents/release.md:5,14`, `.agents/skills/checking-deploy-status/SKILL.md:10,13,19`, and `docs/INDEX.md:92`.
- **Behavior and failure paths:** PR workflow contains no `secrets.` references, only `pull_request` trigger, no deploy/auth steps, emulator db/web/workshop E2E; main workflow has push main/dispatch triggers, content E2E with Firestore secret, change detection, deploy infra/web/ingest with existing needs/if conditions, and success gate; scheduled workflow has schedule only and Firestore secret; docs point to `main.yml` for main/deploy and list new workflows; no intermediate state drops main/deploys/catalog drift.
- **Acceptance criteria:** `! grep -n 'secrets\.' .github/workflows/ci.yml`; `! grep -n 'pull_request_target' .github/workflows/ci.yml .github/workflows/main.yml .github/workflows/scheduled-checks.yml`; `grep -n 'pull_request:' .github/workflows/ci.yml`; no `push:` or `workflow_dispatch:` in `ci.yml`; `grep -n 'push:' .github/workflows/main.yml` and `workflow_dispatch:` present; `grep -n 'schedule:' .github/workflows/scheduled-checks.yml`; `workflow-boundaries.test.ts` passes all assertions for triggers, secret-free PR workflow, secret-bearing trusted workflows, and content E2E location; Ruby YAML parse passes for all three files; docs contain no stale `ci.yml` reference for main deploy; diff preserves old deploy needs/if conditions except intentional formatting.
- **Verification:** `pnpm --filter @pokedojo/scripts exec vitest run lib/workflow-boundaries.test.ts`; `ruby -ryaml -e 'ARGV.each { |f| YAML.load_file(f) }' .github/workflows/ci.yml .github/workflows/main.yml .github/workflows/scheduled-checks.yml`; exact grep commands above; `pnpm lint`, `pnpm typecheck`, `pnpm test`; pre-merge controlled same-repo PR run shows `Success` green and workflow logs contain no secret-use steps (does not prove fork secret absence, see manual QA); post-merge `gh run list --workflow main.yml` confirms main push checks/content E2E/deploy behavior; `gh workflow run main.yml --ref main -f deploy_target=none` then `gh run view` confirms checks pass with no deploy; first `gh run list --workflow scheduled-checks.yml` confirms scheduled drift run.
- **Docs updates:** workflow-name references only in `docs/agents/release.md:5,14`, `.agents/skills/checking-deploy-status/SKILL.md:10,13,19`, `docs/INDEX.md:92`. Do not edit release command/tag content owned by #591/#605.
- **Depends on:** None.
- **Rollback or stop:** Revert single slice commit; restores original `ci.yml` and removes new workflows/tests/docs refs. Stop if branch protection context would change from `Success`, if deploy job conditions or vars cannot be preserved, if any PR workflow needs a secret, or if scheduled secret workflow cannot stay schedule-only.

### Slice 2: Retire stale PRs and record disposition

- **Value:** Contributors and maintainers see current CI work and closed stale PRs with clear ownership/drop rationale.
- **Scope:** comment on and close PR #602 and PR #604 as superseded using the complete disposition map in Decisions; update ticket #631 manual QA/follow-up checkboxes and Worktree record as stages progress; no code or workflow changes.
- **Behavior and failure paths:** closing PRs does not alter branch contents or repository settings; if #604 contains a change group the human wants preserved, stop before closing and open/fold that group into an owner ticket; if #605 remains blocked and human has not explicitly accepted the pending-gate drop at plan approval, do not close #604.
- **Acceptance criteria:** #602 closed with comment mapping cost caching to dropped public-repo obsolete work; #604 closed with comment mapping every live file group from the disposition map (caching/setup actions, concurrency, detect-changes/Success, pulumi-up-dev concurrency, release gate/scripts/docs, release.sh content, e2e-content, set-catalog-drift including main-push trigger, image-cdn docs, review reports) to dropped, replaced by #631, owned by #605/#591, or dropped pending #605 reliance; #591 and #605 remain open/unchanged; no release script or production settings changes in diff.
- **Verification:** `gh pr view 602 --json state` closed; `gh pr view 604 --json state` closed; `gh issue view 591` and `gh issue view 605` still open; `git diff --name-only origin/main...HEAD` matches Slice 1 scope only.
- **Docs updates:** dispositions recorded in PR comments and ticket record; no repo docs.
- **Depends on:** Slice 1 merged or ready to merge; close stale PRs only after replacement workflow lands.
- **Rollback or stop:** Reopen PRs only if human requests; branches remain available. Stop before closing if human wants any dropped #604 group retained.

## Manual QA and verification notes

- Fork PR proof: with only one GitHub account and 0 forks, actual fork PR cannot be opened by this agent. Pre-merge evidence is the committed workflow-boundary test, absence of `secrets.` in `ci.yml`, and same-repo PR run showing `Success` with no secret steps. Manual QA requires either a human-opened controlled fork PR showing `Success` or explicit human acceptance recorded in ticket #631 that structural proof plus controlled same-repo run suffices.
- Main/scheduled proof: same-repo PR runs do not prove main/scheduled triggers. Post-merge confirm `main.yml` on push includes content E2E and deploy behavior, controlled `workflow_dispatch` with `deploy_target=none` runs checks without deploy, and first scheduled `scheduled-checks.yml` run completes. Same-repo PR runs never count as fork proof.
- `ci.yml` success gate is the branch-protection context `Success`; verify after merge in `gh api repos/cdierkens/pokedojo/branches/main/protection` and on a PR.

## Risks and stop points

- **Atomic split regression window:** creating new workflows and trimming `ci.yml` must be one commit/slice; stop if changes cannot land together in one PR/merge state.
- **Duplicated job definitions:** main and PR workflows can drift; keep steps copied verbatim and review diff for parity. Stop if a reusable workflow would be required and could expose secrets to PR workflow.
- **Deploy gating parity:** preserve existing needs/if conditions exactly; content E2E gates deploy-web only, not deploy-infra/deploy-ingest. If changing gating is desired, escalate to human separately.
- **Branch protection context:** required check is exactly `Success` on `main`; stop if renaming jobs or workflow changes required context; branch protection changes need explicit human approval.
- **#604 dropped release-gate group relies on pending #605:** main-defined `workflow_run` gate, tag-push stub, check scripts, and release-gate doc rewrites are dropped relying on #605's planned release protection. #605 is currently blocked/escalate in review at confidence 82 with critical public Pulumi passphrase exposure requiring human action, pending operator slices, and a branch conflict with main #636. Human approval of this plan explicitly accepts dropping #604 while #605 remains pending; record in #604 closure comment. Stop before closing #604 if #605 is still blocked and human has not explicitly accepted this risk.
- **Coordination with #605:** local branch `fix/605-release-deploy-protection` is not pushed to origin and is behind origin/main #636 with a `docs/agents/release.md` conflict; its commits touch `ci.yml` deploy guards/dead-loop removal, release.yml, deploy-infra.yml, release.sh, infra, and release docs. If #631 lands first, #605 must rebase its deploy guard/dead-loop changes into `main.yml` and resolve docs conflicts; if #605 lands first after rebase, #631 must preserve its guards in `main.yml` and avoid modifying `release.yml`/`deploy-infra.yml`. #631 does not depend on #605 completing, but closing #604 relies on explicit human acceptance of pending #605. Do not touch release script or production settings here.
- **Coordination with #591:** #591 owns release script/docs content; #631 only changes workflow-name references in `docs/agents/release.md`, `checking-deploy-status` skill, and `docs/INDEX.md`. Rebase docs lines if #591/#605 lands first.
- **Coordination with #622:** #622 owns adding production build/server smoke to PR CI and modifying the `Success` gate. If #631 lands first, #622 must add its job to `ci.yml` and include it in `Success` gate, and mirror main workflow if needed. Do not implement #622 work here.
- **Fork manual QA access:** no second account and 0 forks; do not claim a fork run without evidence. Record explicit human acceptance or human-opened fork PR.
- **Scheduled secret workflow trust:** schedule-only trigger and default branch checkout are the trust boundary; adding `workflow_dispatch` or PR trigger is a stop point.
- **Stale docs:** direct workflow references named above must be updated in this ticket; leaving them stale is a review failure.
- **Scheduled run lag:** daily drift check can lag up to 24h; first-run confirmation may need follow-up after schedule time. Do not add dispatch to force it.

## Open questions

None. Manual QA fork verification fallback is recorded as human acceptance if no second account is available.
