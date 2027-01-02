---
title: Make workflow_dispatch deploy_target=none skip deploy jobs
status: active
date: 2027-01-01
---

# Make workflow_dispatch deploy_target=none skip deploy jobs

## Ticket

- Ticket: https://github.com/cdierkens/pokedojo/issues/667
- Worktree branch: `fix/667-dispatch-deploy`
- Worktree path: `.worktrees/fix-667-dispatch-deploy`
- Problem: manual `workflow_dispatch` on `main.yml` with `deploy_target=none` still ran Deploy Web, Deploy Ingest, and Deploy Infra. On dispatch, `dorny/paths-filter@v3` has no before-SHA payload and falls back to last-commit detection. In the shallow checkout it can report all filters changed, so the detect-changes branch in the deploy conditions turns a no-deploy dispatch into a deploy.
- Intended outcome: manual `main.yml` dispatch with `deploy_target=none` skips Deploy Web, Deploy Ingest, and Deploy Infra while running non-deploy checks. Explicit deploy targets and normal push-to-main change detection keep existing behavior.
- Done criteria: a controlled `workflow_dispatch` with `deploy_target=none` skips all three deploy jobs, or equivalent guard tests prove the condition handling with green CI. Tests cover missing before-SHA dispatch context and normal push detection. Required deploy guards and release protections are unchanged.

## Scope and non-goals

In scope:

- Add an explicit `deploy_target != 'none'` guard to the `deploy-infra`, `deploy-web`, and `deploy-ingest` job conditions in `.github/workflows/main.yml`, preserving their existing main-ref, check-result, deploy dependency, change-detection, and explicit-target clauses.
- Update `scripts/lib/workflow-boundaries.test.ts` exact condition allowlists and add scenario coverage for the actual deploy job conditions: dispatch with `deploy_target=none` while all change-detection outputs are `'true'`, normal push detection, and explicit targets.
- Update `docs/agents/release.md` to state that manual dispatch with `deploy_target=none` runs checks without deploy jobs.

Non-goals:

- No change to `detect-changes`, its filters, `dorny/paths-filter@v3` inputs or version, or checkout `fetch-depth`.
- No change to explicit target OR semantics for `all`, `infra`, `web`, or `ingest`, and no change to behavior when `deploy_target` is omitted on dispatch.
- No change to check jobs, content E2E, build and smoke, WIF permissions, deploy steps, the `Success` gate, `release.yml`, `deploy-infra.yml`, or production tag policy.
- No new workflow, script, dependency, UI, API, or data change.

## Behavior and systems model

Actors and inputs:

- A maintainer dispatches `main.yml` from `refs/heads/main` and selects `deploy_target=none`.
- A merge to `main` triggers the same workflow from a `push` event with no `deploy_target` input.
- GitHub Actions evaluates each deploy job's `if` using the event, change-detection outputs, and dependency results.

Behavior after the change:

- Each deploy job condition requires `github.event.inputs.deploy_target != 'none'` in addition to its current logic.
- On `workflow_dispatch` with `deploy_target=none`, all three deploy conditions are false even if `needs.detect-changes.outputs.infra`, `.web`, and `.ingest` are all `'true'`. All three deploy jobs are skipped before checkout, auth, build, Pulumi, or Cloud Run update steps run.
- On `workflow_dispatch` with `all`, `infra`, `web`, or `ingest`, the new guard is true and the existing condition logic still decides each deploy job.
- On `push` to `main`, `github.event.inputs.deploy_target` is absent, so the new guard is true and the existing change-detection logic remains in control.
- Non-deploy checks run normally on every event. The `Success` gate already treats skipped deploy jobs as optional and fails only if a required check fails or a deploy job actually ran and failed, so a `none` dispatch stays green when checks pass.

Failure and recovery paths:

- Missing before-SHA context can make change detection report every filter changed. The deploy_target none guard is independent of those outputs, so it still skips every deploy job.
- If a deploy job condition is accidentally edited so one service loses the guard, the boundary scenario test for dispatch none with all outputs true fails.
- If the guard accidentally blocks push or explicit targets, the normal push detection and explicit target scenario tests fail.
- Rollback is reverting the squash commit. No data, infrastructure state, or resource migration is involved.

System boundaries:

- `main.yml` owns event handling and deploy gating.
- `workflow-boundaries.test.ts` reads the committed workflow YAML and enforces exact conditions plus scenario behavior.
- `docs/agents/release.md` records the operator-facing release contract.

## Approach and tradeoffs

Chosen approach: add `github.event.inputs.deploy_target != 'none'` at each deploy job boundary, leaving detection and all other gating in place.

Why it fits:

- The failure is that a no-deploy instruction is combined with an OR that can become true from unreliable detection output. Requiring `deploy_target != 'none'` before the existing OR makes the explicit instruction authoritative at the deploy boundary.
- Push events have no deploy_target input, so the guard does not alter normal change detection. Non-none dispatch targets also keep their current behavior.
- The change is a three-condition workflow guard plus tests and one documentation sentence, with no new job or dependency and no effect on deploy credentials or release protections.

Tradeoffs and risks:

- The guard is repeated in all three deploy conditions, so one service could be missed. Exact condition assertions and scenario tests cover all three jobs together.
- The workflow remains a YAML expression, so local tests need a small evaluator for the subset of GitHub expression syntax used by these conditions. Exact normalized-string assertions remain the primary structural guard; the evaluator only verifies representative behavior.
- The fix does not make change detection accurate on dispatch; it makes `none` authoritative. Dispatch with an omitted target still follows today's behavior and may deploy from detected changes. The ticket only promises explicit `deploy_target=none`.

Rejected alternatives:

- Change `detect-changes` outputs to false when `deploy_target=none`: moves the deploy decision into a detection job and changes output semantics. A direct guard protects the deploy boundary even if detection later reports true.
- Skip `detect-changes` on `none`: removes work on that path but changes the job graph and depends on skipped-job output behavior, while still leaving deploy conditions without an explicit none guard.
- Change checkout `fetch-depth` or configure a `base` SHA for paths-filter: can improve dispatch change detection, but does not guarantee explicit `none` overrides real changes and changes detection behavior for other targets.
- Add a separate dispatch-only "no deploy" job or output: adds a job and more conditions for a rule that three existing conditions can state directly.
- Change explicit targets so only the selected service can deploy: expands scope and changes documented existing target behavior.

## Decisions

Agent decisions (routine, reversible, required by the ticket constraints):

- Guard each deploy job condition directly with `github.event.inputs.deploy_target != 'none'`; keep `detect-changes`, explicit target OR clauses, check-result clauses, and deploy dependency clauses unchanged.
- Land the workflow change, exact boundary test updates, scenario tests, and release-contract sentence in one slice so the strict condition assertions never land out of sync.
- Add table-driven tests that evaluate the actual deploy job `if` expressions with the workflow's event and `needs` context. Use a test-local evaluator limited to the operators and `always()` call in these conditions; no new dependency.
- Document only the explicit `deploy_target=none` behavior in `docs/agents/release.md`. Do not update the `docs/infrastructure.md` key-rotation runbook because its dispatch remains valid and becomes safer.

No domain terms or architecture decisions need a glossary or ADR entry.

## Repo facts

- `.github/workflows/main.yml:3-17` declares `push` on `main` and `workflow_dispatch` with optional choice `deploy_target` options `none`, `all`, `infra`, `web`, `ingest`.
- `.github/workflows/main.yml:153-178` defines `detect-changes` with `actions/checkout@v6` default shallow checkout and `dorny/paths-filter@v3` filters for `infra`, `web`, and `ingest`. On dispatch, the before field is absent; `dorny/paths-filter@v3` logs `'before' field is missing in event payload - changes will be detected from last commit` and runs `git log --format= --no-renames --name-status -z -n 1`, which can mark all paths changed in the shallow checkout.
- Run 53041513769 (`workflow_dispatch`, recorded in ticket #667 and `docs/reports/release-change-631.report.json` as dispatched with `deploy_target=none`) ran all three deploy jobs. Its Detect Changes log contains the missing-before warning. Deploy Infra's image-unchanged check passed, but dev web and ingest redeployed.
- `.github/workflows/main.yml:181-189`, `:230-239`, and `:269-278` currently combine each job's main-ref and dependency checks with `needs.detect-changes.outputs.* == 'true' || deploy_target == '<service>' || deploy_target == 'all'`. None of the three conditions excludes `deploy_target == 'none'`.
- `.github/workflows/main.yml:303-326` has `success` run with `always()`, requires typecheck, lint, unit-test, e2e-test, and build-and-smoke, and treats deploy jobs as optional unless one ran and failed.
- `scripts/lib/workflow-boundaries.test.ts:211-228` allowlists exact job conditions, `:545-569` asserts triggers, input choices, and job ordering, and `:781-815` asserts the exact deploy conditions. Any workflow condition change requires updating these expectations.
- Baseline on this worktree at `f59408b40971a43023cf92f4b9a8753e0664f7c8`: `pnpm install --frozen-lockfile` succeeded, and `pnpm --filter @pokedojo/scripts exec vitest run lib/workflow-boundaries.test.ts` passed 5 tests.
- `docs/agents/release.md:10-26` documents the main CI checks and change-detected deploy jobs and main-only deploy dispatch, without stating `deploy_target=none` semantics.
- `docs/infrastructure.md:132` uses `gh workflow run main.yml -f deploy_target=none` for Firestore key rotation verification; the fix keeps content E2E running and skips deployments, so the runbook does not need an edit.

## Planning lenses

- **Lenses:** None. This is a GitHub Actions deploy-condition guard and its workflow boundary tests; no UI, API, or data contract is touched.

## Slices

### Slice 1: Make deploy_target=none authoritative at the deploy boundary

- **Value:** A maintainer can dispatch `main.yml` with `deploy_target=none` to run checks without any dev deploy, even when change detection sees missing before-SHA context and reports every filter changed.
- **Scope:**
  - Add `github.event.inputs.deploy_target != 'none'` to `deploy-infra`, `deploy-web`, and `deploy-ingest` conditions in `.github/workflows/main.yml`, keeping every existing clause and step unchanged.
  - Update exact expected condition strings and allowlists in `scripts/lib/workflow-boundaries.test.ts`.
  - Add scenario coverage that reads the three actual deploy conditions from `main.yml` and evaluates them. Required cases: dispatch `none` with all detect outputs true skips all three; push with a matching detect output runs that deploy; push with all detect outputs false skips all three; explicit `all`, `infra`, `web`, and `ingest` preserve current target behavior; failed required checks still block deploy-web and deploy-ingest.
  - Add one sentence to `docs/agents/release.md` describing manual `deploy_target=none` dispatch as checks-only while explicit targets and push detection keep existing behavior.
- **Behavior and failure paths:** On dispatch `none`, all deploy conditions evaluate false regardless of detect outputs, so no deploy step or auth runs. On push, absent input is not `none`, so change detection controls deploy jobs as before. On explicit non-none targets, existing OR logic is unchanged. Skips remain acceptable to the `Success` gate.
- **Acceptance criteria:** All three deploy job conditions contain the none guard, with existing clauses unchanged. Dispatch `workflow_dispatch` with `deploy_target=none` and all detect outputs `'true'` evaluates all three deploy conditions false. Push detection still evaluates matching deploy conditions true and non-matching ones false. Explicit target values retain existing outcomes. No deploy steps, permissions, check gates, or release workflows change. Release contract documents the behavior.
- **Verification:** `pnpm --filter @pokedojo/scripts exec vitest run lib/workflow-boundaries.test.ts`; YAML parse check for changed workflow; `pnpm lint`, `pnpm typecheck`, `pnpm test`. After approved merge, `gh workflow run main.yml --repo cdierkens/pokedojo --ref main -f deploy_target=none`, then `gh run view <run-id>` confirms non-deploy checks and `Success` pass and Deploy Infra, Deploy Web, and Deploy Ingest are skipped. Confirm the next normal push to `main` still deploys affected services.
- **Docs updates:** `docs/agents/release.md` one-sentence manual dispatch behavior note.
- **Depends on:** none.
- **Rollback or stop:** Revert the squash commit to restore prior conditions. Stop if any change is needed to deploy steps, WIF permissions, check jobs, release protections, explicit target behavior, or `detect-changes`; stop if the controlled dispatch shows any deploy job started or any deploy auth step ran.

## Risks and stop points

- A partial guard could skip only one or two deploy jobs. The scenario test asserts all three and the exact-condition test fails on missed jobs.
- Writing the guard in a way that treats an absent push input as `none` could disable normal main deploys. The push scenario test uses an event context with no deploy_target input and asserts matching deploys still run.
- A test-local expression evaluator can grow beyond the syntax used by these conditions and drift from GitHub behavior. Keep it limited to property lookups, string equality/inequality, boolean operators, parentheses, and `always()`, and rely on exact YAML condition assertions for structure.
- The fix does not change omitted-target dispatch behavior. Do not broaden scope to make empty dispatch input mean `none` without a separate decision.
- Stop if local tests or CI cannot prove the guard without changing deploy protections or other workflow behavior.

## Open questions

None.
