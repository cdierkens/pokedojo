---
title: Make workflow_dispatch deploy_target=none skip deploy jobs
status: superseded
date: 2027-01-01
---

# Make workflow_dispatch deploy_target=none skip deploy jobs

## Source

- Ticket: https://github.com/cdierkens/pokedojo/issues/667
- Plan: `docs/plans/2027-01-01-dispatch-deploy-none.md` (status active; approved by Chris on 2027-01-01 with "approve"; plan challenge round 1 pass/proceed at confidence 90 with 0 findings and 0 missing audits at `docs/reports/challenge-artifact-plan-2027-01-01-dispatch-deploy-none-round-1.report.json`)
- Glossary and ADRs: None. No domain term or architecture decision is added; the change is a reversible CI condition guard and test update.

## Change summary

Add `github.event.inputs.deploy_target != 'none'` to the `deploy-infra`, `deploy-web`, and `deploy-ingest` job conditions in `.github/workflows/main.yml`. On manual dispatch with `deploy_target=none`, all three deploy conditions evaluate false even when `detect-changes` reports every filter true. Push-triggered change detection, omitted-target dispatch behavior, and explicit `all`, `infra`, `web`, and `ingest` target behavior remain unchanged.

Update `scripts/lib/workflow-boundaries.test.ts` to keep exact normalized condition assertions in sync and add scenario tests that evaluate the committed deploy conditions. Document the explicit `deploy_target=none` behavior in `docs/agents/release.md`. Do not change `detect-changes`, deploy steps, permissions, check jobs, the `Success` gate, or any other workflow.

## Code touchpoints

### 1. `.github/workflows/main.yml`

Add the guard immediately after `github.ref == 'refs/heads/main' &&` in all three deploy job `if` blocks, keeping the remaining clauses and YAML multiline style intact.

- `deploy-infra` (`:181-189`) normalized condition becomes exactly:
  ```text
  github.ref == 'refs/heads/main' && github.event.inputs.deploy_target != 'none' && (needs.detect-changes.outputs.infra == 'true' || github.event.inputs.deploy_target == 'infra' || github.event.inputs.deploy_target == 'all')
  ```
  Use this YAML block shape:
  ```yaml
    if: |
      github.ref == 'refs/heads/main' &&
      github.event.inputs.deploy_target != 'none' && (
        needs.detect-changes.outputs.infra == 'true' ||
        github.event.inputs.deploy_target == 'infra' ||
        github.event.inputs.deploy_target == 'all'
      )
  ```

- `deploy-web` (`:230-238`) normalized condition becomes exactly:
  ```text
  github.ref == 'refs/heads/main' && github.event.inputs.deploy_target != 'none' && always() && (needs.typecheck.result == 'success' && needs.lint.result == 'success' && needs.unit-test.result == 'success' && needs.e2e-test.result == 'success' && needs.build-and-smoke.result == 'success') && (needs.deploy-infra.result == 'success' || needs.deploy-infra.result == 'skipped') && (needs.detect-changes.outputs.web == 'true' || github.event.inputs.deploy_target == 'web' || github.event.inputs.deploy_target == 'all')
  ```
  Add the guard as its own line with `&&` after the `github.ref == 'refs/heads/main' &&` line, before `always() &&`. Keep every existing check, dependency, and target clause unchanged.

- `deploy-ingest` (`:269-277`) normalized condition becomes exactly:
  ```text
  github.ref == 'refs/heads/main' && github.event.inputs.deploy_target != 'none' && always() && (needs.typecheck.result == 'success' && needs.lint.result == 'success' && needs.unit-test.result == 'success') && (needs.deploy-infra.result == 'success' || needs.deploy-infra.result == 'skipped') && (needs.detect-changes.outputs.ingest == 'true' || github.event.inputs.deploy_target == 'ingest' || github.event.inputs.deploy_target == 'all')
  ```
  Use the same guard line placement as `deploy-web`.

Do not change the `detect-changes` job, `workflow_dispatch` input declaration and choices, any `needs` list, any deploy step, permissions, the `Success` job, or any other workflow file.

### 2. `scripts/lib/workflow-boundaries.test.ts`

#### Exact condition assertions

Update the three `main.yml` deploy condition strings in both places they are asserted, with no other condition changes:

- `ALLOWED_JOB_IFS["main.yml"]["deploy-infra"]` (`:217-218`)
- `ALLOWED_JOB_IFS["main.yml"]["deploy-ingest"]` (`:219-220`)
- `ALLOWED_JOB_IFS["main.yml"]["deploy-web"]` (`:221-222`)
- The exact `deploy-infra`, `deploy-web`, and `deploy-ingest` condition assertions in `it("keeps Success gates and deploy conditions exact")` (`:786-815`)

Use the exact normalized strings from Code touchpoints 1. Keep all other `ALLOWED_JOB_IFS`, `ALLOWED_STEP_IFS`, and exact assertions unchanged.

#### Test-local condition evaluator

Add test-only helpers in `scripts/lib/workflow-boundaries.test.ts` to evaluate the actual `if` strings read from `main.yml`. Do not add a production module or dependency.

- Use a flat context type `type DeployConditionContext = Readonly<Record<string, string | undefined>>`. Keys are exact expression paths such as `github.ref`, `github.event_name`, `github.event.inputs.deploy_target`, `needs.typecheck.result`, and `needs.detect-changes.outputs.infra`.
- Implement a tokenizer and recursive parser for the syntax used by the deploy conditions: dotted identifiers including hyphens, single-quoted string literals, `(`, `)`, `==`, `!=`, `&&`, `||`, and the zero-argument call `always()`. Precedence follows GitHub expressions: comparisons, `&&`, then `||`; parentheses override. Do not implement unary `!`.
- Identify `always()` as true. Any other function call, arguments to `always()`, unknown token, unterminated string, or unconsumed trailing token must fail the test with `expect.fail(message)`.
- Resolve identifiers by direct lookup in the flat context. Missing keys resolve to `undefined`. `==` and `!=` use strict equality/inequality so `undefined != 'none'` is true. The final result is boolean.
- Follow repository lint rules: no type assertions (`as`), no `any`, no `try`/`catch`, and no `throw`. Use `expect.fail` for parser failures and typed token unions for tokens.
- Add a helper that builds a default passing context for `main.yml` deploy jobs: `github.ref` is `refs/heads/main`; check results `needs.typecheck.result`, `needs.lint.result`, `needs.unit-test.result`, `needs.e2e-test.result`, and `needs.build-and-smoke.result` are `success`; `needs.deploy-infra.result` defaults to `skipped`; `needs.detect-changes.outputs.infra`, `.web`, and `.ingest` come from boolean inputs as `'true'` or `'false'`; `github.event_name` is supplied; `github.event.inputs.deploy_target` is present only when a target string is supplied.

#### New tests

Add three new `it` blocks after the existing exact-condition assertions. The file will have 8 tests total. Read the condition from `jobMap(parseWorkflow("main.yml"), jobId).if`, pass it to the evaluator, and assert the boolean result for each job.

- Test A, `skips all deploy jobs for deploy_target none even when change detection reports all true`: context has `github.event_name="workflow_dispatch"`, `github.event.inputs.deploy_target="none"`, all three detect outputs `true`, all check results `success`, and `needs.deploy-infra.result="skipped"`. Assert `deploy-infra`, `deploy-web`, and `deploy-ingest` all evaluate false.
- Test B, `preserves push change detection and explicit deploy targets`: iterate the scenario table in Test cases 3 through 11 and assert each job result tuple.
- Test C, `rejects unsupported condition syntax`: assert `expect(() => evaluateDeployCondition(expression, {})).toThrow()` for each of `"unknown()"`, `"always('x')"`, `"'unterminated"`, `"github.ref @ 'main'"`, and `"github.ref == 'main' extra"`. These prove unsupported functions, arguments, unknown characters, unterminated strings, and trailing tokens fail closed instead of silently evaluating.

## Data and interface shapes

- `workflow_dispatch.inputs.deploy_target` remains optional choice with options `none`, `all`, `infra`, `web`, `ingest`.
- Deploy job condition inputs remain `github.ref`, `github.event.inputs.deploy_target`, `needs.detect-changes.outputs.{infra,web,ingest}`, and the existing check and `needs.deploy-infra.result` fields. The only new condition requirement is `github.event.inputs.deploy_target != 'none'` on all three deploy jobs.
- No data model, API payload, schema, storage, dependency, lockfile, or generated-file change.

## Test cases

1. Existing exact-condition test `keeps Success gates and deploy conditions exact` asserts the three normalized deploy conditions listed in Code touchpoints 1, while all existing trigger, input option, job order, `needs`, `Success`, and deploy step assertions remain unchanged. Fails after adding tests and before implementation because the three normalized conditions lack the `github.event.inputs.deploy_target != 'none'` clause.
2. Dispatch `deploy_target=none` with missing-before context simulated as all detect outputs `'true'`, all checks `success`, deploy-infra `skipped`: `deploy-infra` false, `deploy-web` false, `deploy-ingest` false. Fails before implementation because all three currently evaluate true from the detect outputs.
3. Normal push with no `deploy_target` input, all detect outputs `true`, all checks `success`, deploy-infra `success`: `deploy-infra` true, `deploy-web` true, `deploy-ingest` true. This proves the guard treats an absent push input as not `none`.
4. Mixed normal push with no `deploy_target` input, detect outputs infra `false`, web `true`, ingest `false`, all checks `success`, deploy-infra `skipped`: `deploy-infra` false, `deploy-web` true, `deploy-ingest` false. This proves a matching deploy job runs while non-matching jobs skip.
5. Normal push with no `deploy_target` input, all detect outputs `false`, all checks `success`, deploy-infra `skipped`: all three false.
6. Dispatch with `deploy_target` omitted, all detect outputs `true`, all checks `success`, deploy-infra `success`: all three true, preserving existing omitted-target behavior.
7. Dispatch `deploy_target=all`, all detect outputs `false`, all checks `success`, deploy-infra `success`: all three true.
8. Dispatch `deploy_target=infra`, all detect outputs `false`, all checks `success`, deploy-infra `success`: `deploy-infra` true, `deploy-web` false, `deploy-ingest` false.
9. Dispatch `deploy_target=web`, all detect outputs `false`, all checks `success`, deploy-infra `skipped`: `deploy-infra` false, `deploy-web` true, `deploy-ingest` false.
10. Dispatch `deploy_target=ingest`, all detect outputs `false`, all checks `success`, deploy-infra `skipped`: `deploy-infra` false, `deploy-web` false, `deploy-ingest` true.
11. Push with detect outputs infra `false`, web `true`, ingest `true`, `needs.typecheck.result="failure"`, all other checks `success`, deploy-infra `skipped`: all three false; this proves failed required checks still block `deploy-web` and `deploy-ingest`.
12. Evaluator rejection test: each malformed input listed in Test C causes `evaluateDeployCondition` to fail through `expect.fail` rather than silently returning a boolean.

## Verification commands

Run from `.worktrees/fix-667-dispatch-deploy` after tests-first implementation:

1. Targeted workflow boundary suite:
   ```bash
   pnpm --filter @pokedojo/scripts exec vitest run lib/workflow-boundaries.test.ts
   ```
   Expected after implementation: 8 tests passed. During the red phase, after the test and allowlist updates but before the workflow edit, 4 tests fail and 4 pass: the three existing tests that run `assertNoDisabledOrMaskedSteps`/`assertAllowedConditions` against `main.yml` fail because `ALLOWED_JOB_IFS` expects the new guard, and Test A fails because the old conditions evaluate true for `deploy_target=none`; the PR, scheduled, Test B push/explicit-target, and Test C evaluator-rejection tests pass. After the workflow edit, all 8 pass.
2. Strict YAML parse of the changed workflow:
   ```bash
   ruby -ryaml -e 'YAML.load_file(ARGV[0])' .github/workflows/main.yml
   ```
   Expected: exit 0.
3. Repository checks:
   ```bash
   pnpm lint
   pnpm typecheck
   pnpm test
   git diff --check
   ```
   Expected: all pass.
4. After approved release only, controlled dispatch and readback:
   ```bash
   gh workflow run main.yml --repo cdierkens/pokedojo --ref main -f deploy_target=none
   gh run list --workflow=main.yml --repo cdierkens/pokedojo --event=workflow_dispatch --limit 1 --json databaseId,headSha,status,conclusion
   gh run view <run-id> --repo cdierkens/pokedojo --json jobs --jq '.jobs[] | {name,conclusion}'
   ```
   Expected: non-deploy checks and `Success` succeed; `Deploy Infra`, `Deploy Web`, and `Deploy Ingest` are `skipped`. Then confirm the next normal push to `main` still runs the affected deploy jobs.

## Docs and generated updates

- Update `docs/agents/release.md` after the main CI deploy bullet (`:19-26`) with one sentence: `Manual dispatch with deploy_target=none runs the non-deploy checks without any deploy job; explicit deploy targets and push change detection keep their existing selection behavior.`
- No generated files, release notes, glossary, or ADR updates.

## Rollback and stop points

- Rollback: revert the implementation commit to restore the prior three deploy conditions, test assertions, and release-contract sentence. No data, runtime resource, or infrastructure state changes are involved.
- Stop if the fix requires touching `detect-changes`, any deploy step, permissions, `release.yml`, `deploy-infra.yml`, the `Success` gate, or omitted-target or explicit-target behavior.
- Stop if the evaluator needs a new dependency, a production module, type assertions, `throw`, `try`/`catch`, or `any` to satisfy lint.
- Stop if targeted tests, repository checks, or the post-merge controlled dispatch show any deploy job or deploy auth step running for `deploy_target=none`, or show normal push deployment behavior changed.

## Open gaps

None.
