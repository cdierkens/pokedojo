---
title: Align limitless-decklists output health policy
status: active
date: 2026-12-25
---

# Align limitless-decklists output health policy

## Source

- Ticket: [#598](https://github.com/cdierkens/pokedojo/issues/598) "fix(ingest): align limitless-decklists output health policy"
- Plan: `docs/plans/2026-12-25-limitless-decklist-policy.md` (active)
- Parent follow-up: #594 / `docs/reports/production-follow-up-594.report.json`
- Glossary and ADRs: existing `CONTEXT.md` vocabulary; no new term or ADR required.

## Change summary

Move `limitless-decklists` from `DAILY_REQUIRED` to `DAILY_WEEKLY_OUTPUT` so normal gaps between official event decklist publications do not report zero-output, and extend the framework status test to pin the weekly window for both Limitless sources.

## Code touchpoints

### `packages/types/src/ingest-status.ts`

- In `INGEST_SOURCE_HEALTH_CONFIG`, change line 43:
  ```ts
  "limitless-decklists": DAILY_WEEKLY_OUTPUT,
  ```
  replacing `"limitless-decklists": DAILY_REQUIRED`.
- Keep `"limitless-tournaments": DAILY_WEEKLY_OUTPUT` and all other source entries unchanged.

### `packages/ingest-framework/src/status.test.ts`

- Replace the `limitless-tournaments`-only test with one that loops over `["limitless-tournaments", "limitless-decklists"]`.
- For each source:
  - Build 3 daily zero-output runs with `recentRunsBySource: { [source]: threeRuns }`.
  - Assert `output.state === "healthy"` and `output.consecutiveZeroRuns === 3`.
  - Build 14 daily zero-output runs with `recentRunsBySource: { [source]: fourteenRuns }`.
  - Assert `output.state === "zero-output"` and `output.consecutiveZeroRuns === 14`.

### `docs/reports/`

- Add `verify-change-598.report.json` with command results and the live identity audit.
- Add the parent `release-change-594.report.json` and `production-follow-up-594.report.json` follow-up records.
- Add release and production follow-up reports for #598 after deploy.

### Unchanged files

- `apps/ingest/src/sources/limitless-decklist-source.ts` and its tests.
- `packages/logic/src/ingest-health.ts` and its tests.
- `apps/ingest/src/main.ts`, discovery, work, watermarks, and BigQuery queries.
- `infra/**`, `apps/web/**`, and catalog docs.

## Data and interface shapes

- No schema, row, watermark, API, UI, or infrastructure shape changes.
- `IngestSourceHealthConfig` still uses `{ cadence, outputCadence, outputPolicy }`; only the mapping for `limitless-decklists` changes to `{ cadence: "daily", outputCadence: "weekly", outputPolicy: "required" }`.
- `INGEST_SOURCE_HEALTH_CONFIG` still has 16 tracked sources and no `twitter`.

## Test cases

1. **Weekly output window for Limitless sources** (`packages/ingest-framework/src/status.test.ts`): for both `limitless-tournaments` and `limitless-decklists`, 3 consecutive zero daily runs report healthy with `consecutiveZeroRuns: 3`; 14 consecutive zero daily runs report `zero-output` with `consecutiveZeroRuns: 14`. Fails before implementation because `limitless-decklists` maps to `DAILY_REQUIRED` and reports `zero-output` at 3 runs.
2. **Existing regression tests** (`status.test.ts`): source count is 16, `twitter` is absent, quiet source behavior, weekly cadence staleness, failure precedence, and existing required-source tests remain green.
3. **Health classifier regression** (`packages/logic/src/ingest-health.test.ts`): weekly threshold behavior remains 14 daily zero runs and `youtube-vods` tests remain green.

## Verification commands

- `pnpm --filter @pokedojo/ingest-framework test` -> 10 files / 78 tests pass.
- `pnpm lint` -> 9/9 tasks pass.
- `pnpm typecheck` -> 11/11 tasks pass.
- `pnpm test` -> 11/11 tasks pass.
- Post-deploy: `pnpm ops status --json` -> 16 tracked sources, `limitless-decklists` output state healthy, overall `zeroOutput` 0.

## Docs and generated updates

- Add `docs/plans/2026-12-25-limitless-decklist-policy.md`, this spec, and `docs/reports/verify-change-598.report.json`.
- Record #594 release and production follow-up reports that were previously untracked in the merged follow-up worktree.
- No generated files, glossary, ADRs, or `docs/INDEX.md` changes required.

## Rollback and stop points

- Revert the `fix(ingest): align limitless-decklists output health policy` commit; health status returns to `DAILY_REQUIRED` with no data migration.
- Stop and return to planning if the change requires a new health policy variant, changes discovery/work behavior, or affects another source.

## Open gaps

None.
