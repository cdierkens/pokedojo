---
title: Align limitless-decklists output health policy
status: active
date: 2026-12-25
---

# Align limitless-decklists output health policy

## Ticket

- Issue: [#598](https://github.com/cdierkens/pokedojo/issues/598) "fix(ingest): align limitless-decklists output health policy".
- Parent release: [#594](https://github.com/cdierkens/pokedojo/issues/594) and PR #596 follow-up.
- Worktree: branch `fix/limitless-decklist-policy`, path `.worktrees/fix-limitless-decklist-policy`.
- Problem: post-deploy QA for #594 found no missing official Limitless decklist identities. `limitless-decklists` still used `DAILY_REQUIRED`, so a normal gap between official events reports `zero-output` (last output 2026-12-22, consecutive zero runs 4).
- Intended outcome: `limitless-decklists` uses the weekly output window with required policy, matching `limitless-tournaments`, and the health test pins 3 zero runs as healthy and 14 zero runs as zero-output. The live identity audit is documented for closure.
- Done criteria: `limitless-decklists` maps to `DAILY_WEEKLY_OUTPUT`; framework status tests cover both Limitless sources; `pnpm lint`, `pnpm typecheck`, and `pnpm test` pass; verification evidence records 0 missing official decklist identities.

## Scope and non-goals

In scope:

- Change the `limitless-decklists` health config entry in `packages/types/src/ingest-status.ts`.
- Extend the weekly output window test in `packages/ingest-framework/src/status.test.ts` to cover both `limitless-tournaments` and `limitless-decklists`.
- Record the #594 release/follow-up reports and the #598 verification report.

Non-goals:

- Changing Limitless discovery, work, watermark, row identity, or BigQuery queries.
- Backfilling or rewriting raw items or watermarks.
- Changing other sources, RSS, Twitter, UI catalog, or infrastructure.
- Adding a new health policy variant.

## Behavior and systems model

- `INGEST_SOURCE_HEALTH_CONFIG` maps each tracked source to cadence, output cadence, and output policy. `limitless-decklists` runs daily, so it keeps daily run cadence while changing expected output cadence to weekly with required policy.
- `classifySourceOutput` reports `healthy` below the threshold. With daily cadence and weekly output, the threshold is 14 consecutive zero runs or output older than 14 days.
- After deploy, the existing last output of 2026-12-22 is within the 14-day window and the current zero-run count is below 14, so `pnpm ops status --json` should report `limitless-decklists` healthy and the overall zero-output count as 0.
- The source still alerts if no output lands for 14 consecutive daily runs or if the last output is older than 14 days.

## Approach and tradeoffs

Reuse the existing `DAILY_WEEKLY_OUTPUT` config. It already matches `limitless-tournaments`, `rss-feeds`, and `youtube-vods`.

Tradeoffs:

- Off-season gaps longer than 14 days still trigger `zero-output`. The #594 decision accepted that residual for weekly-window sources; decklist publication follows official event cadence.
- Marking the source `quiet` was rejected because a genuine failure to collect new decklists should still alert after the weekly window.

## Decisions

Settled with the human:

- Fix #598 now by moving `limitless-decklists` to weekly output policy and adding the health test (2026-12-25).

Recorded by the agent:

- Reuse `DAILY_WEEKLY_OUTPUT` instead of adding a new config shape.
- Cover both Limitless sources in one looped regression test.
- Preserve the current live audit evidence in `docs/reports/verify-change-598.report.json`.

## Repo facts

- `packages/types/src/ingest-status.ts:43` maps `"limitless-decklists": DAILY_REQUIRED` before this change; `"limitless-tournaments": DAILY_WEEKLY_OUTPUT` is at line 47.
- `packages/logic/src/ingest-health.ts` defines the 14-day weekly output stale threshold and 14-run daily threshold.
- `packages/ingest-framework/src/status.test.ts:310` had a `limitless-tournaments`-only weekly-window test.
- `docs/reports/production-follow-up-594.report.json` records `limitless-decklists` as the only remaining zero-output source and links issue #598.

## Planning lenses

- Lenses: data and health-policy classification; no UI, API, schema, or infrastructure surface changes.
- Reused pieces: `DAILY_WEEKLY_OUTPUT` in `packages/types/src/ingest-status.ts`; `getStatusSummary` and `makeLayers` in `packages/ingest-framework/src/status.test.ts`.
- Missing shared pieces: none.

## Slices

### Slice 1: Weekly output policy and health regression test

- Value: normal gaps between official Limitless events stop surfacing as zero-output alerts, while a real multi-week collection failure still alerts.
- Scope: update the `limitless-decklists` health config entry; update the framework status test to loop over `limitless-tournaments` and `limitless-decklists`.
- Behavior and failure paths: 3 consecutive zero daily runs report healthy for both sources; 14 consecutive zero daily runs report zero-output with consecutiveZeroRuns 14 for both sources; existing source count, quiet, weekly cadence, and failure tests remain unchanged.
- Acceptance criteria: `pnpm --filter @pokedojo/ingest-framework test` passes 10 files / 78 tests; `pnpm lint`, `pnpm typecheck`, and `pnpm test` pass; `docs/reports/verify-change-598.report.json` records the audit.
- Verification: targeted framework test, full lint/typecheck/test, CI on PR #599, and post-deploy `pnpm ops status --json`.
- Docs updates: plan, spec, verification report, release report, and follow-up report.
- Depends on: none.
- Rollback or stop: revert the config and test commit; no data migration. Stop if the fix requires a new policy variant or changes other sources.

## Risks and stop points

- Weekly threshold residual: off-season gaps longer than 14 days still alert. Accepted for event-driven weekly sources.
- Misclassification risk: if the health policy bypasses `INGEST_SOURCE_HEALTH_CONFIG`, the new test and post-deploy status check will catch it.
- Rollback: simple code revert; no schema or data change.

## Open questions

None.
