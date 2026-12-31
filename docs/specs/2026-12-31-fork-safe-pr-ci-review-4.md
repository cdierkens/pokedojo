---
title: Make PR CI secret-free for forks and move trusted checks off PR triggers (review 4)
status: superseded
date: 2026-12-31
Supersedes: docs/specs/2026-12-31-fork-safe-pr-ci-review-3.md
---

# Make PR CI secret-free for forks and move trusted checks off PR triggers (review 4)

## Source

- Ticket: https://github.com/cdierkens/pokedojo/issues/631
- Plan: `docs/plans/2026-12-31-fork-safe-pr-ci-review-1.md` (active; approved 2026-12-31)
- Review reports: `docs/reports/review-change-631-round-5.report.json` (fail/escalate 93; accepted F1 shell trailing whitespace, F2 unguarded env).
- Findings addressed: F1 normalizeShell trims trailing whitespace per line; F2 workflow/job/unasserted-step env unguarded (BASH_ENV bypass). Rejected out-of-scope CI findings (working-directory, privileged job graph, permissions maps) remain unguarded per judge.
- Routing: test-only guard fixes; human authorized fix ("do the fix"). No workflow behavior changes.
- Active prior spec: `docs/specs/2026-12-31-fork-safe-pr-ci-review-3.md` (becomes superseded after pass).
- Glossary and ADRs: None new.

## Change summary

Workflows/docs remain byte-identical to `603619d0`. Update `scripts/lib/workflow-boundaries.test.ts` only:

1. **normalizeShell preserves trailing whitespace:** replace per-line `.trim()` with leading-whitespace-only strip (e.g. `line.replace(/^\s+/u, "")`), keep comment-line filter and line joins, strip only leading/trailing blank lines of whole string (e.g. `.replace(/^\n+|\n+$/gu, "")`) instead of `.trim()`. Exact Success gate script comparisons continue matching current workflow bytes while a line ending `\ ` no longer equals continuation `\`.
2. **Owner-scoped env guard:** add `ALLOWED_STEP_ENVS` keyed by workflow file -> job id -> step name -> exact env map; assert every requested env matches exactly and every unlisted job/step has no env:
   - Workflow-level `doc.env` must be undefined for all five workflows.
   - Every job `job.env` must be undefined for all five workflows.
   - Every step with `env` must have its owner listed with exact map; unlisted steps must have `step.env` undefined.
   - Allowed maps:
     - `ci.yml` job `e2e-test` step `Run Playwright E2E tests (workshop, fully emulated)`: `{ POKEDOJO_ENV: "dev" }`.
     - `main.yml` job `e2e-test`: `Set up Firestore credentials` -> `{ FIRESTORE_SERVICE_ACCOUNT_KEY_B64: "${{ secrets.FIRESTORE_SERVICE_ACCOUNT_KEY_B64 }}" }`; `Seed Firestore (dev)` -> `{ GOOGLE_APPLICATION_CREDENTIALS: "/tmp/firestore-key.json", GOOGLE_CLOUD_PROJECT: "${{ vars.GOOGLE_CLOUD_PROJECT }}", FIRESTORE_DATABASE_ID: "(default)", POKEDOJO_ENV: "dev" }`; `Run Playwright E2E tests (workshop, fully emulated)` -> `{ POKEDOJO_ENV: "dev" }`; `Run Playwright E2E tests (content, real dev Firestore)` -> same four-key map as Seed; job `deploy-infra` step `Pulumi up` -> `{ PULUMI_CONFIG_PASSPHRASE: "${{ secrets.PULUMI_CONFIG_PASSPHRASE }}" }`.
     - `deploy-infra.yml` job `pulumi-up` step `Pulumi up` -> `{ PULUMI_CONFIG_PASSPHRASE: "${{ secrets.PULUMI_CONFIG_PASSPHRASE }}" }`.
     - `scheduled-checks.yml` job `set-catalog-check`: `Set up Firestore credentials` -> `{ FIRESTORE_SERVICE_ACCOUNT_KEY_B64: "${{ secrets.FIRESTORE_SERVICE_ACCOUNT_KEY_B64 }}" }`; `Check committed set catalog against Firestore` -> `{ GOOGLE_APPLICATION_CREDENTIALS: "/tmp/firestore-key.json", GOOGLE_CLOUD_PROJECT: "${{ vars.GOOGLE_CLOUD_PROJECT }}", FIRESTORE_DATABASE_ID: "(default)" }`.
     - `release.yml`: no env allowed.
   - Call `assertAllowedEnv(workflowFile, doc)` inside `assertNoDisabledOrMaskedSteps` so all five workflows in test 1 and per-workflow tests enforce it.
3. Keep all prior helpers/guards/tests unchanged (exact if allowlist, shell/defaults rejection, setup-node/java with, exact step sequences, recursive secrets, continue-on-error undefined/false all jobs/steps, etc.). Exactly 5 top-level tests.

## Code touchpoints

- `scripts/lib/workflow-boundaries.test.ts` only: adjust `normalizeShell`; add `ALLOWED_STEP_ENVS` and `assertAllowedEnv`; wire into `assertNoDisabledOrMaskedSteps`. No manifest/lock/workflow/doc behavior changes.

## Test cases

1. All previous 5 test behavioral assertions remain exact and pass; `normalizeShell` preserves trailing space after continuation backslash so double-quoted `\ ` mutation fails exact Success script comparisons while current `|` scripts pass.
2. Env guard rejects workflow-level `env: BASH_ENV`, job-level `env: BASH_ENV`, and extra `env: BASH_ENV` on required steps (e.g. pnpm test/typecheck/scan/workshop/content/credential/seed/scheduled check) and any step not in allowlist, while allowed exact env maps pass.
3. Mutation matrix adds: double-quoted Success script with backslash + escaped space on continuation line must fail; workflow/job/step `BASH_ENV: .github/benv.sh` on ci/main/scheduled must fail; extra env key on allowed steps must fail; remove allowed env key must fail. All prior round1-5 mutation matrix cases remain.

## Verification commands

- `pnpm --filter @pokedojo/scripts exec vitest run lib/workflow-boundaries.test.ts` -> 5 passing.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` -> all pass.
- Temp-copy mutation probes above fail as expected; `git diff 603619d0..HEAD -- .github docs/agents .agents docs/INDEX.md` empty; `git diff --check` clean.

## Docs and generated updates

- Spec review-4 active; prior specs superseded; report/ticket records. No generated files.

## Rollback and stop points

- Revert test-only commit/spec review-4 records; workflows/docs unchanged. Stop if current valid workflows fail guards or behavior change needed.

## Open gaps

None.
