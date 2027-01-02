---
title: Make workflow_dispatch deploy_target=none skip deploy jobs
status: active
date: 2027-01-01
Supersedes: docs/specs/2027-01-01-dispatch-deploy-none.md
---

# Make workflow_dispatch deploy_target=none skip deploy jobs

## Source

- Ticket: https://github.com/cdierkens/pokedojo/issues/667
- Plan: `docs/plans/2027-01-01-dispatch-deploy-none.md` (status active; approved by Chris on 2027-01-01; plan challenge round 1 pass/proceed confidence 90, 0 findings, 0 missing audits)
- Original spec: `docs/specs/2027-01-01-dispatch-deploy-none.md` (superseded by this review-1 revision; spec challenge round 2 pass/proceed confidence 92)
- Review: `docs/reports/review-change-667-round-1.report.json` (outcome partial / recommendation revise, reviewed head `c0c44056fe268b83a60d63e257462b3a452e6300`, confidence 88, missing audits 0)
- Glossary and ADRs: None. No domain term or architecture decision is added.
- Review-fix scope: accepted finding F1 is a test-helper fidelity gap only. It does not change workflow behavior, plan scope, or production code; it applies GitHub's implicit `success()` gate for jobs whose condition has no status function and adds failed-check scenarios.

## Inherited requirements

All original spec sections in `docs/specs/2027-01-01-dispatch-deploy-none.md` remain required and unchanged, including Source, Change summary, Code touchpoints for `.github/workflows/main.yml` and `docs/agents/release.md`, Data and interface shapes, Test cases 1-12, Verification commands, Docs and generated updates, Rollback and stop points, and Open gaps, except for the test-helper update and added scenarios below. No production workflow or docs file changes are expected in this review fix; only `scripts/lib/workflow-boundaries.test.ts` changes.

## Change summary

Teach the test-only deploy condition evaluator to mirror GitHub Actions job-level implicit status gating. A job whose raw `if` does not call a status function such as `always()` is implicitly wrapped in `success()` over its direct `needs` results. `deploy-infra` has no status function and directly needs typecheck, lint, unit-test, and detect-changes, so a failed direct need must skip it even when a detect output is true. `deploy-web` and `deploy-ingest` call `always()` and keep their explicit check-result clauses. Add scenarios proving both direct-need failure blocks deploy-infra and a non-needed check failure such as e2e does not block deploy-infra.

## Code touchpoints

### Modify `scripts/lib/workflow-boundaries.test.ts` only

- Update the `deployContext` options type with an optional `e2eTestResult?: "failure" | "success"` property. Add `"needs.e2e-test.result": options.e2eTestResult ?? "success"` to the returned flat context (replacing the current hardcoded `"needs.e2e-test.result": "success"` entry). Add `"needs.detect-changes.result": "success"` to the default flat context. Keep `needs.deploy-infra.result` default `skipped` and existing options unchanged.
- Add a test-only helper that detects whether a normalized condition string calls `always()` by tokenizing it and looking for an identifier token with value `always` immediately followed by an `lparen` token. Do not use substring search. Use the existing `tokenizeCondition` and token union.
- Add a test-only helper to evaluate a deploy job with GitHub job-level semantics:
  1. Read the job's normalized `if` with `deployJobCondition`.
  2. Evaluate the raw condition with `evaluateDeployCondition`.
  3. If the condition calls `always()`, return the raw condition value because explicit status handling suppresses implicit success gating.
  4. Otherwise, require every direct need from `listOf(jobMap(doc, jobId).needs)` to have `context["needs.<need>.result"] === "success"`. Return raw condition value only when all direct needs are successful; missing, failed, skipped, or other direct-need results make the job false.
- Update `expectDeployOutcome` to use this job-level helper instead of calling `evaluateDeployCondition` directly for each deploy job. Keep `evaluateDeployCondition` as the pure expression evaluator and keep its Test C syntax rejection behavior unchanged.
- Add two scenario rows to the existing `preserves push change detection and explicit deploy targets` table after the existing typecheck failure row:
  - Push, no `deploy_target`, detect outputs `{ infra: true, ingest: false, web: false }`, `needs.typecheck.result="failure"`, all other check results `success`, `needs.deploy-infra.result="skipped"`: expected `{ infra: false, ingest: false, web: false }`. This fails before the implicit success gate because raw `deploy-infra` evaluates true from `outputs.infra=true`.
  - Push, no `deploy_target`, detect outputs `{ infra: true, ingest: false, web: false }`, `needs.e2e-test.result="failure"`, typecheck/lint/unit results `success`, `needs.deploy-infra.result="success"`: expected `{ infra: true, ingest: false, web: false }`. This proves implicit success only checks direct needs for `deploy-infra` (e2e is not a direct need) while `deploy-web` still skips from its explicit e2e check clause.
- Do not change any production workflow, production source, docs, or dependency. Do not alter existing scenarios or Test A/Test C assertions.

## Data and interface shapes

- `DeployConditionContext` remains a flat `Readonly<Record<string, string | undefined>>`. Add the default key `"needs.detect-changes.result": "success"`.
- `deployContext` options gain `e2eTestResult?: "failure" | "success"` and map it to `"needs.e2e-test.result"`, defaulting to `"success"`. Other context keys and options are unchanged.
- The scenario table expected tuple remains `{ infra: boolean; ingest: boolean; web: boolean }`.
- No workflow interface, input, output, permission, or data shape changes.

## Test cases

1-12. Inherited unchanged from `docs/specs/2027-01-01-dispatch-deploy-none.md`, including exact normalized conditions, dispatch none with all detect outputs true, normal/mixed push detection, explicit targets, omitted-target dispatch, and evaluator syntax rejection. The file still contains 8 Vitest `it` blocks.

13. Push with failed direct need and `outputs.infra=true`: construct the context with `deployContext({ eventName: "push", outputs: { infra: true, ingest: false, web: false }, typecheckResult: "failure", deployInfraResult: "skipped" })`. It has no `deploy_target`, `needs.typecheck.result="failure"`, lint/unit/e2e/build results `success`, `needs.detect-changes.result="success"`, and `needs.deploy-infra.result="skipped"`. Expected deploy outcome `{ infra: false, ingest: false, web: false }`. Fails before the helper fix because raw deploy-infra evaluates true; passes after implicit success gating.

14. Push with failed non-needed e2e and `outputs.infra=true`: construct the context with `deployContext({ eventName: "push", outputs: { infra: true, ingest: false, web: false }, e2eTestResult: "failure", deployInfraResult: "success" })`. It has no `deploy_target`, `needs.e2e-test.result="failure"`, typecheck/lint/unit results `success`, `needs.detect-changes.result="success"`, and `needs.deploy-infra.result="success"`. Expected deploy outcome `{ infra: true, ingest: false, web: false }`. This proves the implicit gate uses only deploy-infra's direct needs while deploy-web still honors its explicit e2e clause.

## Verification commands

Run from `.worktrees/fix-667-dispatch-deploy` after tests-first implementation:

1. Targeted workflow boundary suite:
   ```bash
   pnpm --filter @pokedojo/scripts exec vitest run lib/workflow-boundaries.test.ts
   ```
   Expected after fix: 8 tests passed. During red phase after adding the two scenario rows but before updating the helper, 1 test fails and 7 pass: the `preserves push change detection and explicit deploy targets` test fails on the new failed-direct-need deploy-infra expectation while all other tests pass.
2. Repository checks:
   ```bash
   pnpm lint
   pnpm typecheck
   pnpm test
   git diff --check
   ```
   Expected: all pass.
3. Fresh multi-lens review round 2 after the fix, followed by target verification only if review passes.

## Docs and generated updates

None. No workflow, runtime doc, glossary, ADR, generated file, or release note change. Only the review-1 spec, its report, and challenge reports are added to docs on this branch; update the ticket review/spec record.

## Rollback and stop points

- Rollback: revert the test-helper change and two scenario rows; no production behavior changes.
- Stop and route back to write-plan or the human if the fix requires touching `.github/workflows/main.yml`, `docs/agents/release.md`, production code, or workflow behavior, or if any existing scenario changes outcome. Otherwise implement the test-only helper gate and scenarios, rerun checks, and hand off to a fresh review round 2.

## Open gaps

None. F1 is a test-helper correction within approved plan and spec behavior; all original requirements remain in force.
