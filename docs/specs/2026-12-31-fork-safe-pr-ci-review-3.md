---
title: Make PR CI secret-free for forks and move trusted checks off PR triggers (review 3)
status: superseded
date: 2026-12-31
Supersedes: docs/specs/2026-12-31-fork-safe-pr-ci-review-2.md
---

# Make PR CI secret-free for forks and move trusted checks off PR triggers (review 3)

## Source

- Ticket: https://github.com/cdierkens/pokedojo/issues/631
- Plan: `docs/plans/2026-12-31-fork-safe-pr-ci-review-1.md` (active; approved 2026-12-31)
- Review finding reports: `docs/reports/review-change-631-round-3.report.json` (fail/escalate 94, cap; human authorized round 4), `docs/reports/review-change-631-round-4.report.json` (fail/escalate 94)
- Findings addressed: round-3 F1-F7 tests (setup-node/java `with`, exact env, continue-on-error all jobs/steps, shell line structure, exact step sequence, condition wrapper) already implemented in 7cb7185; round-4 F1 falsy/other `if` conditions allowlist; round-4 F2 shell/defaults bypass guard; round-4 F3 record current implementation in spec revision.
- Routing: test-only/regression-guard and spec-record fixes within approved plan amendment; human authorized fix and review round 5 beyond cap ("follow rec").
- Active prior spec: `docs/specs/2026-12-31-fork-safe-pr-ci-review-2.md` (becomes superseded after pass).
- Glossary and ADRs: None new.

## Change summary

Workflow YAML and docs remain byte-identical to `603619d0`. Current test implementation at `7cb7185` already covers round-3 fixes; this revision documents it and adds round-4 guards in `scripts/lib/workflow-boundaries.test.ts`:

- **Helper contract (already implemented):** strict `yaml.parseAllDocuments` with single document/error/top-level mapping assertions; `normalizeCondition` strips optional outer `${{ ... }}` and collapses whitespace; `normalizeShell` preserves line structure/backslashes, drops full-line shell comments `.trim()` each line; `assertNoSecrets` recursively checks parsed keys/values for `/\bsecrets\b/iu` or credential names; `assertUnnamedRuns` exact ordered unnamed steps with `run`; `stepSequence` exact ordered named steps (name wins over uses) / uses / run; `assertSetupNodeWith` exact `{ cache: "pnpm", "node-version": 24 }` for every `actions/setup-node@v6`; setup-java exact `{ distribution: "temurin", "java-version": "21" }`; `assertEnv` deep-equals full env maps; `assertContinueOnErrorAllowed` requires value `undefined` or strictly boolean `false`; `assertGateEnabled` checks Success job/step `if` normalized `always()`, continue-on-error allowed, single step; `assertNoDisabledOrMaskedSteps` traverses every job/step in ci/main/scheduled (called for all workflows where useful).
- **New owner-scoped `if` allowlist:** allowed conditions bind to exact workflow + job (+ step name). Any job not listed, or step not listed under its job, must have `if` absent; any present `if` must equal the exact normalized value for its owner. Wrong-owner placement of an otherwise allowed condition fails.
  - `ci.yml` job `success`: `always()`; step `success.Check required jobs`: absent or `always()` (owner allows optional `always()`).
  - `main.yml` jobs: `detect-changes` -> `github.ref == 'refs/heads/main' || github.event_name == 'workflow_dispatch'`; `deploy-infra` -> `needs.detect-changes.outputs.infra == 'true' || github.event.inputs.deploy_target == 'infra' || github.event.inputs.deploy_target == 'all'`; `deploy-web` -> `always() && (needs.typecheck.result == 'success' && needs.lint.result == 'success' && needs.unit-test.result == 'success' && needs.e2e-test.result == 'success') && (needs.deploy-infra.result == 'success' || needs.deploy-infra.result == 'skipped') && (needs.detect-changes.outputs.web == 'true' || github.event.inputs.deploy_target == 'web' || github.event.inputs.deploy_target == 'all')`; `deploy-ingest` -> `always() && (needs.typecheck.result == 'success' && needs.lint.result == 'success' && needs.unit-test.result == 'success') && (needs.deploy-infra.result == 'success' || needs.deploy-infra.result == 'skipped') && (needs.detect-changes.outputs.ingest == 'true' || github.event.inputs.deploy_target == 'ingest' || github.event.inputs.deploy_target == 'all')`; `success` -> `always()`; step `deploy-infra.Verify Cloud Run images unchanged` -> `always() && steps.images-before.outcome == 'success'`; step `success.Check required jobs` -> absent or `always()`.
  - `deploy-infra.yml` job `pulumi-up` step `Verify Cloud Run images unchanged` -> `always() && steps.images-before.outcome == 'success'`; no job `if`.
  - `scheduled-checks.yml` and `release.yml`: no job or step `if`.
  - Every other job/step in every workflow must have absent `if`. Any other `if` (including `0`, `''`, `null`, `false && true`, `${{ 0 == 1 }}`, `failure()`, branch comparisons, `success()`, or an allowed predicate placed on a different job/step) fails tests.
- **New shell/defaults guard:** for all five workflows assert top-level `defaults` is undefined; for every job assert `job.defaults` is undefined; for every step assert `step.shell` is undefined. Working-directory is not rejected (existing `infra` working-directory in deploy-infra/Pulumi step is legitimate and judge rejected guarding it as out of scope; no other new working-directory guard). Mutations adding top-level `defaults.run.shell`, job `defaults.run.shell`, or step `shell` (including `'true {0}'`) fail.
- **Call all-workflow invariants:** in test 1, after parsing every workflow, call condition allowlist and shell/defaults guards on all five files; keep semantic assertions per workflow tests.

## Code touchpoints

- `scripts/lib/workflow-boundaries.test.ts` only: add owner-scoped `ALLOWED_JOB_IFS` and `ALLOWED_STEP_IFS` maps keyed by workflow file -> job id -> exact normalized condition (step map keyed job id -> step name -> condition, with `success.Check required jobs` optional absent-or-always rule), and `assertAllowedConditions(workflowName, doc)` enforcing absent `if` for unlisted owners; extend `assertNoDisabledOrMaskedSteps` to reject `defaults`/`shell` and call allowlist; ensure called for all five workflows in test 1 and relevant workflow tests. Tests still exactly 5 top-level tests.
- No manifest, lockfile, workflow, docs behavior, or plan amendment changes beyond spec review-3/report records.

## Data and interface shapes

- No production interfaces. Test helpers parse YAML maps; `normalizeCondition` strips one optional `${{ ... }}` wrapper; allowed conditions compared by exact normalized string.
- Active spec review-3 supersedes review-2; base/review-1/review-2 remain historical with status superseded.

## Test cases

1. Workflow filename set/triggers exact; no pull_request_target; all five workflows pass allowed-condition/shell/defaults guards.
2. PR workflow exact triggers/jobs/steps/sequences, secret-free recursive token check, exact setup-node with, exact env, all job/step continue-on-error and if guards.
3. Main workflow exact triggers/dispatch/jobs/sequences/e2e step envs/with, secret/content scope, all guards.
4. Scheduled workflow exact schedule/permissions/job/sequence/with/env, all guards.
5. Success gates/deploy conditions exact normalized scripts/conditions/needs; gate enabled/not masked; wrapped `${{ always() }}` passes.

Mutation matrix additions required: `if: 0`, `if: ''`, `if: null`, `if: false && true`, `if: ${{ 0 == 1 }}`, `if: failure()`, `if: github.ref == 'refs/heads/nope'` on required jobs/steps and deploy steps must fail; wrong-owner placement must fail (e.g. detect-changes predicate on ci lint scan-contexts step or ci workshop E2E step, deploy-infra condition on e2e-test step, verify step condition on a required step, `always()` on a required job/step); `if: ${{ always() }}` on Success job/step passes; existing allowed conditions at their exact owners pass; step `shell: 'true {0}'` on Success check step/required run step, workflow `defaults.run.shell`, and job `defaults.run.shell` must fail; all prior round1-4 mutations (setup-node/java with drift, extra/missing env, continue-on-error expressions/quoted/numeric/null on Success/deploy, trailing backslash/ folded scalar, step reorder/extra/missing, secret forms, multiline flow/indentless trigger, malformed/duplicate/multi-doc/non-map YAML, extra files, deploy gate changes, quoted triggers) remain failing/pass as appropriate.

## Verification commands

From worktree `ci/631-fork-safe-pr-ci`:

- `pnpm --filter @pokedojo/scripts exec vitest run lib/workflow-boundaries.test.ts` -> 5 passing.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` -> all pass.
- `git diff 603619d0..HEAD -- .github docs/agents .agents docs/INDEX.md` -> empty.
- Temp-copy mutation matrix above exercised; `git diff --check` clean.

## Docs and generated updates

- Spec review-3 active; prior specs superseded; report/ticket records.
- No other docs or generated files.

## Rollback and stop points

- Revert test-only commit/spec review-3 docs; workflows/docs unchanged. Stop if any workflow behavior change needed or guards reject current valid workflows.

## Open gaps

None.
