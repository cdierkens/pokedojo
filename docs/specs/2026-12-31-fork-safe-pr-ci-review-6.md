---
title: Make PR CI secret-free for forks and move trusted checks off PR triggers (review 6 - rebase #605 integration)
status: active
date: 2026-12-31
Supersedes: docs/specs/2026-12-31-fork-safe-pr-ci-review-5.md
---

# Make PR CI secret-free for forks and move trusted checks off PR triggers (review 6 - rebase #605 integration)

## Source

- Ticket: https://github.com/cdierkens/pokedojo/issues/631
- Plan amendment: `docs/plans/2026-12-31-fork-safe-pr-ci-review-1.md` (active)
- Release readiness finding: `docs/reports/challenge-artifact-release-631-round-1.report.json` (partial/revise 88, F1 stale base and regression against merged #605).
- Routing: rebase onto live origin/main 61bd3b8a (which merged #605 release protection and article commits), preserve #605 workflow/docs changes in the split main workflow, update boundary test expectations, rerun review/validation/readiness. Human already approved release? not yet; plan approval covers workflow split; rebase integration is mechanical preservation of merged main changes.

## Change summary

Base branch rebased onto live `origin/main` 61bd3b8a (fetched 2026-12-31). Workflow split remains: `ci.yml` PR-only secret-free, `main.yml` main push/manual dispatch trusted checks + content E2E + deploy jobs, `scheduled-checks.yml` scheduled drift. Preserve #605 changes from main:
- In `main.yml` deploy jobs: main-only guard `github.ref == 'refs/heads/main' &&` retained on deploy-infra/web/ingest, including deploy-infra parenthesized condition; Pulumi CLI writes `"$GITHUB_PATH"` quoted; success gate dead `for job ... done` loop removed (baseline #605) while retaining deploy failure checks.
- `ci.yml` stays PR-only secret-free (no deploy jobs; #605 guards/loop lived in deploy jobs moved to main.yml; PR success gate unchanged).
- `release.yml`, `deploy-infra.yml`, `scripts/release.sh`, infra, and all #605 release-contract content remain as merged on main; docs/agents/release.md keeps #605 release protection text and updates workflow list row 5 and merged PR row 15 to main.yml; docs/INDEX and checking-deploy-status skill main.yml refs retained.
- Boundary test updates: allowed job `if` strings for main deploy-infra/web/ingest include `github.ref == 'refs/heads/main'`; main success normalized script removes dead loop lines; deploy-infra.yml job `pulumi-up` allowed if `github.ref == 'refs/heads/main'`; release.yml deploy-web step `Verify release tag and main ancestry` allowed env `{ TAG_NAME: "${{ github.ref_name }}", TAG_SHA: "${{ github.sha }}" }`; normalizeCondition strips spaces adjacent to parentheses so multiline deploy-infra condition normalizes to canonical string.
- Additional #605 preservation assertions in existing tests: main deploy-infra step `Install Pulumi CLI` normalized run equals `curl -fsSL https://get.pulumi.com | sh && echo "$HOME/.pulumi/bin" >> "$GITHUB_PATH"` (quoted `$GITHUB_PATH`), and release.yml job `deploy-web` has `environment: "production"` (assert in test 1 after parsing all workflows).
- All prior guard behaviors/tests preserved (secrets/env/if/shell/continue-on-error/step sequences/with/ordering/NBSP/ASCII whitespace).

## Code touchpoints

- `.github/workflows/main.yml`: apply #605 guards/quoted GITHUB_PATH/dead-loop removal from merged main.
- `docs/agents/release.md`: #605 content preserved, workflow names updated to main.yml/scheduled.
- `scripts/lib/workflow-boundaries.test.ts`: update expected conditions/script/env allowlists and normalizeCondition paren spacing.
- `docs/infrastructure.md` lines 124 and 132: active CI Firestore key-rotation runbook updated for the split. Current consumers are `scheduled-checks.yml` `set-catalog-check` and `main.yml` `e2e-test`; rotation verification dispatches `main.yml -f deploy_target=none` for content E2E and relies on the scheduled `scheduled-checks.yml` job (or local `pnpm ops set-catalog --check`) for catalog drift. The dated 2026-12-31 rotation record remains historical.
- No changes to #605 infra/release scripts/release.yml/deploy-infra.yml from main.

## Test cases

1. All prior workflow boundary tests pass with updated #605 expectations plus additional assertions; targeted 5/5. Explicitly assert `deploy-infra.yml` `pulumi-up` has `normalizeCondition(if) === "github.ref == 'refs/heads/main'"` so deleting the guard fails.
2. Mutations: remove github.ref main guard from deploy-infra/web/ingest, delete `deploy-infra.yml` `pulumi-up` main-ref guard, restore dead loop, change deploy-infra condition, alter release verify env, unquote `$GITHUB_PATH` in main deploy-infra Pulumi CLI step, remove `environment: production` from release.yml deploy-web must fail tests. Release docs and infrastructure runbook are checked by exact grep verification commands below, not a unit test.
3. Commands: YAML parse, secret/pull_request_target greps, docs refs and #605 release-protection content greps, committed integration diff scope, lint/typecheck/test pass.

## Verification commands

- `pnpm --filter @pokedojo/scripts exec vitest run lib/workflow-boundaries.test.ts` -> 5 pass.
- `ruby -ryaml -e 'ARGV.each { |f| YAML.load_file(f) }' .github/workflows/*.yml` -> exit 0.
- `! grep -n 'secrets\.' .github/workflows/ci.yml`; `! grep -n 'pull_request_target' .github/workflows/*.yml`.
- Docs preservation greps:
  - `grep -n 'main.yml\|scheduled-checks.yml' docs/agents/release.md` -> line 5 workflow list and line 15 Main CI row match.
  - `grep -n 'production.*environment approval\|release protection and safe tagging\|Release freeze\|Break-glass WIF recovery\|Rollback coupling' docs/agents/release.md` -> all #605 release-protection sections still present.
  - `grep -n 'main.yml' .agents/skills/checking-deploy-status/SKILL.md docs/INDEX.md` -> expected workflow references present.
  - `grep -n 'ci.yml' docs/infrastructure.md` -> only the dated 2026-12-31 rotation record mention remains, none in active rotation steps; `grep -n 'scheduled-checks.yml\|main.yml\|pnpm ops set-catalog --check' docs/infrastructure.md` -> updated consumers and dispatch/check lines present.
- Commit all integration edits (main.yml, workflow-boundaries test, docs/spec/report records) first; require `git status --porcelain --untracked-files=all` empty and record full `git rev-parse HEAD`.
- `git diff origin/main..HEAD --stat` reviewed scope; `git diff --check`; `pnpm lint`, `pnpm typecheck`, `pnpm test`.
- Ticket updates after commit: Release plan base `61bd3b8a7b66530539770889090c6e5a805976dd` (or freshly fetched origin/main if moved; record actual base), rebased head exact 40-char `git rev-parse HEAD`, exact 40-char pinned merge SHA field to be filled at merge time (or current head if unchanged), Worktree Reviewed head exact 40-char rebased head.
- Fresh review round 8 on committed rebased SHA, verify-change rebased head, release readiness round 2.

## Docs and generated updates

- Spec review-6 active; prior specs superseded; release readiness report/ticket updated after rebase; no generated files.

## Rollback and stop points

- Revert integration commit/test changes; branch remains rebased on main. Stop if #605 guards/docs conflict with workflow split or tests fail on valid main changes.

## Open gaps

None.
