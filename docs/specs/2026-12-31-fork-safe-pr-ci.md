---
title: Make PR CI secret-free for forks and move trusted checks off PR triggers
status: superseded
date: 2026-12-31
---

# Make PR CI secret-free for forks and move trusted checks off PR triggers

## Source

- Ticket: https://github.com/cdierkens/pokedojo/issues/631
- Plan: `docs/plans/2026-12-31-fork-safe-pr-ci.md` (status active; approved by Chris on 2026-12-31 with "i approve the plan")
- Plan challenge: `docs/reports/challenge-artifact-plan-2026-12-31-fork-safe-pr-ci-round-3.report.json` (pass/proceed, confidence 88, 0 findings, 0 missing audits)
- Glossary and ADRs: None new. Existing `docs/agents/release.md` remains the release contract; this spec changes only workflow file references in selected docs. No ADR is required.

## Change summary

Baseline for all line references below is commit `c1ed8f6` (`git show c1ed8f6:.github/workflows/ci.yml`). Implementation order is mandatory: first snapshot baseline `ci.yml` from `c1ed8f6` (for example `git show c1ed8f6:.github/workflows/ci.yml > /tmp/ci-baseline.yml`), create `.github/workflows/main.yml` and `.github/workflows/scheduled-checks.yml` from that snapshot, then rewrite `.github/workflows/ci.yml`. Do not edit `ci.yml` before deriving the two new files, and commit all workflow changes in one commit.

Atomically replace the single multi-trigger `.github/workflows/ci.yml` with three workflows:

1. `.github/workflows/ci.yml`: `pull_request` only, secret-free, runs typecheck, lint, unit tests, emulator-only database integration, web emulator tests, workshop emulator Playwright E2E, and the required `Success` gate.
2. `.github/workflows/main.yml`: `push` main plus `workflow_dispatch` with `deploy_target`, runs the existing trusted checks including real-dev content Playwright E2E, detect-changes, deploy-infra/deploy-web/deploy-ingest with current conditions, and the existing Success gate.
3. `.github/workflows/scheduled-checks.yml`: daily `schedule` at `17 9 * * *` UTC, no PR or dispatch trigger, runs `Set Catalog Drift` with the Firestore secret.

Add `scripts/lib/workflow-boundaries.test.ts` as a committed regression test for those boundaries. Update workflow names in three docs references. After the replacement workflow lands, close PR #602 and PR #604 with the recorded disposition map. No release script, release contract body, production environment, ruleset, WIF, or credential changes.

## Code touchpoints

### `.github/workflows/ci.yml`

Rewrite the file to contain only the PR workflow:

- Frontmatter:
  - `name: CI`
  - `on:` only `pull_request:` with `branches: [main]` (remove `push` and `workflow_dispatch` blocks).
  - Keep `concurrency:` group `${{ github.workflow }}-${{ github.ref }}` and `cancel-in-progress: true`.
- Keep jobs byte-identical to current lines 27-69:
  - `typecheck` (`name: Type Check`), `lint` (`name: Lint`, including `pnpm ops scan-contexts`), `unit-test` (`name: Unit Tests`, including `pnpm test -- --filter='!web'` and `pnpm --filter web test:coverage`).
- Keep `e2e-test` (`name: E2E Tests`) from current lines 94-146 with these exact deletions only:
  - Delete the `Set up Firestore credentials` step (current lines 110-113).
  - Delete the `Seed Firestore (dev)` step (current lines 114-120).
  - Delete the `Run Playwright E2E tests (content, real dev Firestore)` step (current lines 140-146) and its env block.
  - Keep Playwright install, Java 21 setup, emulator pre-download, db emulator integration, web emulator tests, and workshop Playwright E2E steps exactly.
  - Keep `runs-on: ubuntu-24.04`, timeout, comments, and `POKEDOJO_ENV: dev` on workshop step.
- Delete `set-catalog-check` (baseline lines 71-92), the `# ─── Change Detection (only on main/dispatch) ───` section comment and `detect-changes` (baseline lines 148-174), `deploy-infra` (baseline 176-221), `deploy-web` (baseline 223-259), and `deploy-ingest` (baseline 261-292). No `Change Detection` comment or `detect-changes` job remains.
- Replace `success` (current lines 294-320) with a gate `name: Success` that needs `[typecheck, lint, unit-test, e2e-test]`, `if: always()`, `runs-on: ubuntu-latest`, and one step `Check required jobs` failing unless all four results are `success`; no deploy loop or deploy checks remain.
- The resulting file must contain zero occurrences of `secrets.`, `FIRESTORE_SERVICE_ACCOUNT_KEY_B64`, `--project=content`, `Deploy Web`, `Deploy Ingest`, `Deploy Infra`, `detect-changes`, `set-catalog-check`, `push:`, `workflow_dispatch:`, `pull_request_target`.

### `.github/workflows/main.yml`

Create the trusted main/deploy workflow by moving baseline content from snapshot `/tmp/ci-baseline.yml` (`c1ed8f6`) with exact job parity:

- Frontmatter:
  - `name: Main CI`
  - `on:` `push:` `branches: [main]` and `workflow_dispatch:` with the exact baseline `deploy_target` input definition (baseline lines 8-19: choice options lines `- 'none'`, `- 'all'`, `- 'infra'`, `- 'web'`, `- 'ingest'`, `required: false`, `type: choice`).
  - `concurrency:` group `${{ github.workflow }}-${{ github.ref }}`, `cancel-in-progress: true` (baseline behavior preserved; #604 change to PR-only cancel is not adopted).
- Copy jobs byte-identical from baseline snapshot `c1ed8f6:.github/workflows/ci.yml`:
  - `typecheck`, `lint`, `unit-test` (baseline lines 27-69).
  - `e2e-test` full baseline definition (baseline lines 94-146) including `Set up Firestore credentials`, `Seed Firestore (dev)`, and `Run Playwright E2E tests (content, real dev Firestore)`.
  - `detect-changes` and its section comment (baseline lines 148-174) with baseline filters and `if: github.ref == 'refs/heads/main' || github.event_name == 'workflow_dispatch'`.
  - `deploy-infra` (baseline lines 176-221), `deploy-web` (baseline lines 223-259), `deploy-ingest` (baseline lines 261-292) unchanged, including baseline `needs:` lists, `if:` conditions with `workflow_dispatch` input fallbacks, permissions, setup steps, image builds, Cloud Run updates, and Pulumi steps.
  - `success` (baseline lines 294-320) unchanged, including `needs: [typecheck, lint, unit-test, e2e-test, deploy-infra, deploy-web, deploy-ingest]` and existing failure checks.
- Do not include `set-catalog-check` in this file. Do not alter deploy needs, deploy `if:` conditions, or dispatch fallbacks to add content E2E to infra/ingest.

### `.github/workflows/scheduled-checks.yml`

Create the scheduled Firestore workflow:

- Frontmatter:
  - `name: Scheduled Checks`
  - `on:` only:
    ```yaml
    schedule:
      - cron: '17 9 * * *'
    ```
  - `permissions: contents: read`
- One job `set-catalog-check` copied from baseline snapshot `c1ed8f6:.github/workflows/ci.yml` lines 71-92 (`name: Set Catalog Drift`, `runs-on: ubuntu-latest`, `timeout-minutes: 10`, checkout, pnpm/node setup, Firestore credential decode from `secrets.FIRESTORE_SERVICE_ACCOUNT_KEY_B64`, and `pnpm ops set-catalog --check` with `GOOGLE_APPLICATION_CREDENTIALS`, `GOOGLE_CLOUD_PROJECT`, `FIRESTORE_DATABASE_ID: "(default)"`).
- No `pull_request`, `push`, or `workflow_dispatch` trigger.

### `scripts/lib/workflow-boundaries.test.ts`

Create a Vitest test file (pattern like `scripts/lib/agent-docs.test.ts`) using `node:fs` `readFileSync` and `node:path` `join` with `ROOT = join(import.meta.dirname, "..", "..")`, reading all three workflow files as UTF-8 strings. Include helper `triggerSection(text)` returning the text from start through the line before `jobs:` so checks inspect triggers only.

Five tests with exact assertions:

1. `keeps the PR workflow secret-free and pull_request only`:
   - `ci` contains `name: CI`, no `secrets.`, no `FIRESTORE_SERVICE_ACCOUNT_KEY_B64`, no `GOOGLE_APPLICATION_CREDENTIALS`.
   - trigger section matches `/^\s+pull_request:\s*$/m` and does not match `/^\s+(push|workflow_dispatch|pull_request_target):/m`.
   - `ci` contains `--project=workshop`, `pnpm exec firebase setup:emulators:firestore`, `pnpm --filter @pokedojo/db test:integration`, `pnpm --filter web test:emulator`, `pnpm ops scan-contexts`, `pnpm --filter web test:coverage`, `name: Success`, and exact line `needs: [typecheck, lint, unit-test, e2e-test]`.
   - `ci` does not contain `--project=content`, `Seed Firestore (dev)`, `Set up Firestore credentials`, `Deploy Web`, `Deploy Ingest`, `Deploy Infra`, lowercase deploy job ids `deploy-infra`, `deploy-web`, `deploy-ingest`, `detect-changes`, `Change Detection`, `set-catalog-check`, or `Secrets`.
2. `keeps trusted checks and content E2E in the main workflow`:
   - `main` contains `name: Main CI`; trigger section matches `/^\s+push:\s*$/m`, `/^\s+workflow_dispatch:\s*$/m`, contains `branches: [main]`, `deploy_target`, `required: false`, and all five option lines `- 'none'`, `- 'all'`, `- 'infra'`, `- 'web'`, `- 'ingest'`, and does not match `/^\s+pull_request:/m`.
   - `main` contains `secrets.FIRESTORE_SERVICE_ACCOUNT_KEY_B64`, `Seed Firestore (dev)`, `--project=content`, `Deploy Infra`, `Deploy Web`, `Deploy Ingest`, `name: Success`, and all four baseline `needs:` lines.
3. `keeps scheduled drift off PR and dispatch triggers`:
   - `scheduled` contains `name: Scheduled Checks`; trigger section matches `/^\s+schedule:\s*$/m`, contains `cron: '17 9 * * *'`, and does not match `/^\s+(pull_request|pull_request_target|push|workflow_dispatch):/m`.
   - `scheduled` contains `secrets.FIRESTORE_SERVICE_ACCOUNT_KEY_B64` and `pnpm ops set-catalog --check`.
4. `keeps deploy conditions and Success job dependencies`:
   - `main` contains exact lines `needs: [typecheck, lint, unit-test, detect-changes]`, `needs: [typecheck, lint, unit-test, e2e-test, detect-changes, deploy-infra]`, `needs: [typecheck, lint, unit-test, detect-changes, deploy-infra]`, and `needs: [typecheck, lint, unit-test, e2e-test, deploy-infra, deploy-web, deploy-ingest]`.
   - `main` contains baseline fallback conditions: `needs.detect-changes.outputs.infra == 'true' ||`, `github.event.inputs.deploy_target == 'infra' ||`, `needs.detect-changes.outputs.web == 'true' ||`, `github.event.inputs.deploy_target == 'web' ||`, `needs.detect-changes.outputs.ingest == 'true' ||`, `github.event.inputs.deploy_target == 'ingest' ||`, and `github.event.inputs.deploy_target == 'all'` (twice or more), plus baseline deploy job `if:` result checks for typecheck/lint/unit-test/e2e-test/deploy-infra.
5. `has no pull_request_target trigger in any workflow`:
   - None of `ci`, `main`, `scheduled` contains `pull_request_target`.

### Docs workflow-name references

- `docs/agents/release.md`:
  - Line 5: replace the workflow list with `workflows (.github/workflows/ci.yml, main.yml, scheduled-checks.yml, release.yml, deploy-infra.yml).` (use actual backticks matching file style).
  - Line 14 table row: change workflow cell `CI (ci.yml) with change detection` to `Main CI (main.yml) with change detection`; keep change/target cells unchanged.
  - Do not change release command/tag/release-notes content owned by #591/#605.
- `.agents/skills/checking-deploy-status/SKILL.md`:
  - Line 10: replace `.github/workflows/ci.yml` with `.github/workflows/main.yml`.
  - Line 13: `--workflow=ci.yml` to `--workflow=main.yml`.
  - Line 19: `--workflow=ci.yml` to `--workflow=main.yml`.
  - Leave release workflow and release command sections unchanged.
- `docs/INDEX.md`:
  - Line 92: replace the entire row with exactly `| CI/CD (PR checks, main checks and conditional deploy, scheduled drift) | 🟢 Built | `.github/workflows/ci.yml`, `main.yml`, `scheduled-checks.yml` |`.

### PR closure and ticket bookkeeping operator actions (after Slice 1 merge/main run green)

- Comment on and close `cdierkens/pokedojo#602`: `Superseded by #631: public repo Actions minutes are free; cost-only shared setup/caching actions and CI changes are dropped.`
- Comment on and close `cdierkens/pokedojo#604`: start with `Superseded by #631` and record the plan's per-file disposition map: `ci.yml` workflow_dispatch moved to `main.yml`; cost/caching/setup/build actions and runner pins dropped; `cancel-in-progress` change dropped; detect-changes filter expansion and Success/detect-changes dependency dropped; shared `pulumi-up-dev` concurrency and deploy-infra setup dropped; release-trigger/main-defined release gate/release-tag checks and release-gate doc rewrites dropped relying on pending #605 (human accepted at #631 plan approval); `scripts/release.sh` and release contract content owned by #605/#591; e2e-content folded into `main.yml`; set-catalog-drift replaced by `scheduled-checks.yml` daily schedule only; image-cdn doc changes dropped with build helpers; review reports not carried.
- Leave #591, #605, and #622 unchanged.
- Update ticket #631 body through `gh issue edit 631 --repo cdierkens/pokedojo --body-file -`: check Manual QA boxes with evidence or explicit human acceptance (fork proof, main push content E2E, workflow secret-free inspection, #604/#602/#591 states), check Follow-up boxes (close #602, record #604 disposition), append Spec/Implementation/Review/Release records as stages progress, and update the `## Worktree` record fields (`Reviewed head`, `Cleanup`, `Status`, `Updated`) per stage rules at review/release cleanup.

## Data and interface shapes

- Workflow file names and workflow display names: `ci.yml` / `CI`; `main.yml` / `Main CI`; `scheduled-checks.yml` / `Scheduled Checks`.
- Trigger contract: `ci.yml` only `pull_request` on main; `main.yml` `push` main and `workflow_dispatch` with `deploy_target` choices `none|all|infra|web|ingest`; `scheduled-checks.yml` only `schedule` cron `17 9 * * *`.
- Secret contract: only `main.yml` and `scheduled-checks.yml` reference `secrets.FIRESTORE_SERVICE_ACCOUNT_KEY_B64`; `ci.yml` references no secrets.
- Branch protection contract: required check context stays `Success` from PR workflow; main workflow also defines `Success` for main pushes/dispatches.
- Job dependency contract: PR `Success` needs `[typecheck, lint, unit-test, e2e-test]`; main jobs keep baseline needs: deploy-infra needs `[typecheck, lint, unit-test, detect-changes]`, deploy-web needs `[typecheck, lint, unit-test, e2e-test, detect-changes, deploy-infra]`, deploy-ingest needs `[typecheck, lint, unit-test, detect-changes, deploy-infra]`, main Success needs `[typecheck, lint, unit-test, e2e-test, deploy-infra, deploy-web, deploy-ingest]`.
- No data model, Firestore, API, or dependency change.

## Test cases

1. Workflow boundary test 1 proves PR workflow contains no secrets, only PR trigger, keeps emulator checks/lint/unit/workshop setup, has Success, and omits content E2E/deploy/detect-changes/set-catalog. Fails before: current `ci.yml` contains `secrets.`, `push:`, `workflow_dispatch:`, `set-catalog-check`, `detect-changes`, deploy jobs, and content E2E.
2. Workflow boundary test 2 proves main workflow has main push/dispatch triggers, content E2E and Firestore secret, deploy jobs, and Success, and has no PR trigger. Fails before: `main.yml` does not exist.
3. Workflow boundary test 3 proves scheduled workflow has only schedule cron and Firestore secret check. Fails before: `scheduled-checks.yml` does not exist and current drift job is in PR workflow.
4. Workflow boundary test 4 proves main deploy/Success `needs` lines match baseline parity exactly. Fails before: `main.yml` does not exist; catches accidental gating changes during split.
5. Workflow boundary test 5 proves no workflow contains `pull_request_target`. Fails before: no test existed; guards future reintroduction.
6. Pre-merge controlled same-repo PR run after branch push: PR checks show `Type Check`, `Lint`, `Unit Tests`, `E2E Tests`, `Success` all pass; log/job steps show no `Set up Firestore credentials`, no dev seed, no content E2E, and no `secrets` reference in workflow file. Proves PR path works without secret steps for same-repo PR; does not prove fork secret absence by itself.
7. Manual QA fork check: human opens a controlled fork PR or records explicit acceptance that structural workflow test plus controlled same-repo PR suffices. Fails before: current PR workflow references Firestore secret and fork PR would fail credential decoding/content E2E.
8. Post-merge main push observation: first main push after merge runs `Main CI` with Type Check/Lint/Unit Tests/E2E Tests including content project and Firestore secret steps; deploy jobs run/skip per existing path filters; `Success` appears. Proves main checks still run and content E2E preserved.
9. Post-merge controlled dispatch: `gh workflow run main.yml --ref main -f deploy_target=none`; run completes checks and skips all deploy jobs because changed paths do not match filters and target is none; `Success` passes. Proves manual dispatch path retains none/no-deploy behavior.
10. Scheduled workflow observation: `gh run list --workflow scheduled-checks.yml` shows scheduled run after cron (or first scheduled run recorded in follow-up); `Set Catalog Drift` job runs with credentials and `pnpm ops set-catalog --check`. Proves drift schedule works.
11. Stale PR disposition: after main workflow green, #602 and #604 show closed with the exact disposition comments; #591/#605/#622 remain open and unchanged; `git diff --name-only` for implementation commit matches only workflows, test, and three doc files.

## Verification commands

Run from ticket worktree `ci/631-fork-safe-pr-ci` after implementation:

- `pnpm --filter @pokedojo/scripts exec vitest run lib/workflow-boundaries.test.ts` -> expect 5 tests passing (baseline: file absent, 0 tests).
- `ruby -ryaml -e 'ARGV.each { |f| YAML.load_file(f) }' .github/workflows/ci.yml .github/workflows/main.yml .github/workflows/scheduled-checks.yml` -> exit 0 (YAML parses).
- `! grep -n 'secrets\.' .github/workflows/ci.yml` -> no output, exit 0 via shell negation.
- `grep -n '^  pull_request:' .github/workflows/ci.yml` -> one match; `! grep -nE '^  (push|workflow_dispatch|pull_request_target):' .github/workflows/ci.yml` -> no output.
- `! grep -n 'pull_request_target' .github/workflows/ci.yml .github/workflows/main.yml .github/workflows/scheduled-checks.yml` -> no output.
- `grep -nE '^  (push|workflow_dispatch):' .github/workflows/main.yml` -> both present; `grep -n '^  schedule:' .github/workflows/scheduled-checks.yml` -> present; `grep -n "cron: '17 9 \* \* \*'" .github/workflows/scheduled-checks.yml` -> match.
- `grep -n 'Change Detection' .github/workflows/ci.yml` -> no match; `! grep -n 'detect-changes' .github/workflows/ci.yml` -> no match.
- `grep -n 'github.event.inputs.deploy_target' .github/workflows/main.yml` -> baseline fallback conditions present; `git diff --check` -> clean.
- `git diff --name-only HEAD^ HEAD` (implementation commit) -> exactly `.github/workflows/ci.yml`, `.github/workflows/main.yml`, `.github/workflows/scheduled-checks.yml`, `scripts/lib/workflow-boundaries.test.ts`, `docs/agents/release.md`, `.agents/skills/checking-deploy-status/SKILL.md`, `docs/INDEX.md`.
- `pnpm lint` -> all workspace lint tasks pass.
- `pnpm typecheck` -> all workspace typecheck tasks pass.
- `pnpm test` -> all workspace tests pass; workflow-boundaries adds 5 tests under `@pokedojo/scripts`.
- Pre-merge after pushing branch and opening PR: `gh pr checks <pr> --repo cdierkens/pokedojo` -> required `Success` and underlying checks pass; `gh run view <run_id> --repo cdierkens/pokedojo --json jobs` shows no content E2E / credential steps in PR workflow.
- Manual QA: actual fork PR `Success` or recorded explicit human acceptance in ticket #631 body; do not claim fork proof from same-repo run.
- Post-merge:
  - `gh run list --repo cdierkens/pokedojo --workflow main.yml --limit 5 --json databaseId,event,conclusion,headSha,url` -> merged commit main push run success and includes content E2E.
  - `gh workflow run main.yml --repo cdierkens/pokedojo --ref main -f deploy_target=none` then `gh run watch <id> --repo cdierkens/pokedojo` -> checks pass, deploy jobs skipped.
  - `gh run list --repo cdierkens/pokedojo --workflow scheduled-checks.yml --limit 5` -> first scheduled run appears and succeeds; record in follow-up.
  - `gh pr view 602 --repo cdierkens/pokedojo --json state,comments` and `gh pr view 604 --repo cdierkens/pokedojo --json state,comments` -> both `CLOSED` with `Superseded by #631` comment and #604 full disposition map text; `gh pr view 602 --repo cdierkens/pokedojo --json comments --jq '.comments[].body' | grep -F 'Superseded by #631'` and same for 604 -> matches.
  - `gh issue view 591 --repo cdierkens/pokedojo --json state`, `gh issue view 605 --repo cdierkens/pokedojo --json state`, and `gh issue view 622 --repo cdierkens/pokedojo --json state` -> all `OPEN`.
  - `gh issue view 631 --repo cdierkens/pokedojo --json body` -> Manual QA and Follow-up checkboxes updated with evidence or acceptance, #604/#602 disposition recorded, Worktree record fields updated per stage.

## Docs and generated updates

- `docs/agents/release.md`: workflow list line 5 and main merge row line 14 only.
- `.agents/skills/checking-deploy-status/SKILL.md`: lines 10, 13, 19 only.
- `docs/INDEX.md`: line 92 exact row `| CI/CD (PR checks, main checks and conditional deploy, scheduled drift) | 🟢 Built | `.github/workflows/ci.yml`, `main.yml`, `scheduled-checks.yml` |`.
- Ticket #631 body: Manual QA, Follow-up, stage records, and Worktree record updated per stage as stated above.
- No generated files, migrations, release notes, or glossary/ADR updates.

## Rollback and stop points

- Rollback: revert the single implementation commit on `ci/631-fork-safe-pr-ci`; restores original `.github/workflows/ci.yml` and removes new workflows/test/docs references. Closed PRs #602/#604 can be reopened if human requests; their branches remain.
- Stop and return to planning if any PR workflow job needs a secret, if deploy job needs/conditions cannot match baseline without behavior change, if branch protection context would cease to be `Success`, if scheduled workflow needs dispatch/PR trigger to work, or if #604 disposition drops a group human wants preserved.
- Stop before closing #604 if #605 remains blocked and explicit human acceptance of the pending replacement is not recorded; approval of the plan is recorded as that acceptance.
- Post-merge rollback if main CI/workflow broken: revert commit via main PR; do not manually edit branch protection or release workflows.

## Open gaps

None.
