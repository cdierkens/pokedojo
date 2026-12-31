---
title: Make PR CI secret-free for forks and move trusted checks off PR triggers (review 1 plan amendment)
status: active
date: 2026-12-31
Supersedes: docs/plans/2026-12-31-fork-safe-pr-ci.md
---

# Make PR CI secret-free for forks and move trusted checks off PR triggers (review 1 plan amendment)

## Ticket

- Ticket: https://github.com/cdierkens/pokedojo/issues/631
- Worktree branch: `ci/631-fork-safe-pr-ci`
- Worktree path: `.worktrees/ci-631-fork-safe-pr-ci`
- Review report: `docs/reports/review-change-631-round-2.report.json` (partial/revise, confidence 93, five accepted findings F1-F5).
- Prior plan: `docs/plans/2026-12-31-fork-safe-pr-ci.md` (active, approved 2026-12-31; remains in force except for the decision/slice delta below).
- Human decision: Chris approved the plan amendment to add a direct `yaml` devDependency and use strict YAML parsing for workflow boundary tests on 2026-12-31 ("approved").
- Problem: Base plan recorded "no new dependency or YAML parser" and a dependency-free custom parser was implemented. Review round 2 showed the custom parser fails open on valid YAML forms (multiline flow maps, extra spaces after list dash, escaped quotes, scalar continuations) and does not catch per-job scoping, Success gate disabling, or broader secret-context syntax. Workflow behavior itself is clean and unchanged.
- Intended outcome: Replace the custom parser with the `yaml` package (already resolved in pnpm lock as `yaml@2.9.0` transitively) as a direct devDependency of `@pokedojo/scripts`, and make workflow boundary tests strict and scoped per job/step so F1-F4 regression probes fail and valid formatting passes.
- Done criteria: Plan amendment checked; spec review-2 updated; tests use `parse` from `yaml`; exact workflow triggers/filenames, per-job deploy/Success conditions, per-job step run assertions, secret-context detection, and Success gate step/job disable guards are covered; F1-F4 mutation matrix passes; `pnpm lint`, `pnpm typecheck`, `pnpm test` pass; workflow files and docs remain byte-identical to `603619d0`.

## Scope and non-goals

In scope:

- `scripts/package.json` and `pnpm-lock.yaml`: add direct devDependency `"yaml": "^2.9.0"` (resolved package already present in lock through @effect/cli/vite; no new runtime dependency).
- `scripts/lib/workflow-boundaries.test.ts`: replace custom YAML-subset parser with `parse` from `yaml`; preserve exact test assertions from review-1 spec and add F1-F4 fixes (per-job step command checks; secret context detection; Success job/step disable checks; strict parser).
- Spec revision `docs/specs/2026-12-31-fork-safe-pr-ci-review-2.md` and report records.

Non-goals:

- Any workflow YAML behavior change, docs change, release script change, production setting, or new runtime dependency.
- Adding any package beyond `yaml` (already in lock); no other dependency upgrades.

## Behavior and systems model

- Workflow files stay exactly `/github/workflows` content from `603619d0`: `ci.yml` secret-free PR only, `main.yml` push main + workflow_dispatch with content E2E and baseline deploy gating, `scheduled-checks.yml` schedule-only drift, `release.yml` and `deploy-infra.yml` unchanged.
- Tests parse all `.github/workflows/*.yml` with `yaml` `parse`, rejecting malformed YAML and handling quoted keys, flow/multiline flow collections, comments, block scalars, escapes, sequences, and anchors as the standard parser does. Test helper traverses parsed values to detect `secrets` expression token in any notation.
- Test assertions scope commands and gate checks to owning job/step; they fail when required behavior moves or is disabled and pass valid equivalent YAML formatting.

## Approach and tradeoffs

Chosen approach: use the maintained `yaml` package as a direct devDependency for tests instead of maintaining a bespoke parser.

Why it fits: `yaml` is already present in the workspace lock via transitive dependencies, is a dev-only test dependency, handles full YAML syntax strictly (no fail-open subset), and removes ~200 lines of parser maintenance. The base plan's no-dependency decision was agent-recorded routine and is superseded by human-approved amendment after review evidence.

Tradeoffs: one direct devDependency in `@pokedojo/scripts` manifest/lockfile, no runtime/bundle impact; tests rely on `yaml` parse behavior. Risk is low because package already resolved and no network fetch beyond lockfile if missing; implementation runs `pnpm install --lockfile-only` or `pnpm install` to update importer.

## Decisions

- Human-approved on 2026-12-31: allow direct devDependency `yaml@^2.9.0` in `@pokedojo/scripts`; supersedes base plan decision "no new dependency or YAML parser".
- Agent routine: use `yaml.parse` strict parser in test only; keep existing exact assertions and add F1-F4 scoping/secret/Success step-disable checks; no workflow behavior changes.

## Rejected alternatives

- **Keep dependency-free custom parser:** repeated review findings show fail-open edge cases and high maintenance cost; rejected by human-approved amendment.
- **Add other YAML libraries:** unnecessary; `yaml` already in lockfile.
- **Change workflows to suit parser:** rejected; workflow behavior is correct and must remain unchanged.

## Repo facts

- `docs/plans/2026-12-31-fork-safe-pr-ci.md:107` records the prior no-new-dependency/YAML-parser decision.
- `scripts/package.json` has devDependencies vitest/typescript/tsx but no direct `yaml`; `pnpm why yaml` shows `yaml 2.9.0` through `@effect/cli` and `vite` peer.
- `scripts/lib/workflow-boundaries.test.ts` at head `3149db5` contains custom `WorkflowParser` (~190 lines) and 5 tests.
- `docs/reports/review-change-631-round-2.report.json` records F1-F5 with temp-copy mutation evidence.
- Workflow files at `603619d0` remain unchanged since implementation commit.

## Planning lenses

- **Lenses:** None (test/tooling dependency and test assertion amendment only; no UI, API, or data surface change).
- **Reused pieces:** existing `yaml@2.9.0` transitive package; existing test file and review-1 spec assertions.
- **Missing shared pieces:** none; direct devDependency manifest update is the only shared manifest change.

## Slices

### Slice 1: Replace test parser with yaml dependency and scoped assertions

- **Value:** Workflow boundary tests reliably fail on trigger, secret, deploy-gate, Success-gate, and step-scoping regressions without custom parser fail-open holes.
- **Scope:** `scripts/package.json`, `pnpm-lock.yaml`, `scripts/lib/workflow-boundaries.test.ts`, spec review-2 docs/reports.
- **Behavior and failure paths:** `yaml.parse` parses all workflows; explicit parser error fails test; trigger/filename/per-job assertions include F1-F4 fixes; no workflow behavior change.
- **Acceptance criteria:** F1-F4 mutations fail/pass correctly; targeted tests pass with pinned count; `pnpm lint`, `pnpm typecheck`, `pnpm test` pass; `git diff 603619d0..HEAD -- .github docs/agents .agents docs/INDEX.md` empty.
- **Verification:** targeted `pnpm --filter @pokedojo/scripts exec vitest run lib/workflow-boundaries.test.ts`; Ruby YAML parse all workflows; mutation matrix; full lint/typecheck/test; `git diff --check`.
- **Docs updates:** spec review-2 and reports; ticket review-fix record.
- **Depends on:** approved plan amendment.
- **Rollback or stop:** revert slice commits (test/manifest/lock/docs); workflows untouched. Stop if adding yaml changes runtime deps or if parser cannot meet assertions.

## Risks and stop points

- **Dependency scope:** `yaml` must stay devDependency of scripts only, not runtime dependency; stop if pnpm install adds unexpected packages or runtime graph changes.
- **Lockfile update:** run pnpm install and inspect lockfile diff only adds importer entry for yaml (no version churn); stop on unrelated lockfile changes.
- **Plan/spec consistency:** amend base plan status to superseded by review-1 amendment and update active spec review-2; stop if plan decision conflict remains.
- **Review cap:** round 2 review was second round; next fresh review round 3 is the last before cap; implement all accepted F1-F4 fully to avoid another revise.

## Open questions

None.
