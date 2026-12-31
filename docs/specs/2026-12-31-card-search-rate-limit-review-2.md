---
title: Rate-limit paid Card Search queries across Cloud Run instances (review 2)
status: active
date: 2026-12-31
Supersedes: docs/specs/2026-12-31-card-search-rate-limit-review-1.md
---

# Rate-limit paid Card Search queries across Cloud Run instances (review 2)

## Source

- Ticket: https://github.com/cdierkens/pokedojo/issues/630
- Plan: `docs/plans/2026-12-31-card-search-rate-limit-review-2.md` (status active; approved 2026-12-31).
- Review report: `docs/reports/review-change-630-round-2.report.json` (fail/revise 90; F1 hour-boundary stale-window race; F2-F4 test-only fixes already in `d047f3b`).
- Human decision: Chris replied "Follow recommendations" 2026-12-31 approving newer-window charging semantics.
- Prior spec: `docs/specs/2026-12-31-card-search-rate-limit-review-1.md` (status superseded).

## Change summary

Fix the Firestore Card Search quota transaction so a stale request from an earlier UTC hour can never overwrite a newer stored window. Treat a stored newer `windowKey` as the effective bucket for that subject, enforce limits on its stored count, increment that newer window on allowance, and never write a lower `windowKey`. No changes to canonicalization, limits, charging points, routes, headers, TTL schema, or logging.

## Code touchpoints

### `packages/db/src/queries/card-search-quota-firestore.ts`

- Keep `rateWindowKey(now)` request key `W`.
- For each document snapshot (uid and/or ip), derive effective state:
  - `storedWindowKey` is `snapshot.get("windowKey")` when it is a string, otherwise undefined.
  - `effectiveWindowKey = storedWindowKey !== undefined && storedWindowKey > W ? storedWindowKey : W` (all keys are fixed-width `YYYYMMDDHH`, so lexical order is chronological).
  - `storedCount` is `snapshot.get("count")` when `typeof === "number"`.
  - `currentCount = snapshot.exists && storedWindowKey === effectiveWindowKey && storedCount !== undefined ? storedCount : 0`.
  - `storedExpireAtMs` is `snapshot.get("expireAt")` milliseconds when it is a Firestore `Timestamp` (or object with numeric `toMillis()`); otherwise undefined.
- Limit checks stay uid first then ip, comparing each effective count against 60/600. On a denial, do not write anything.
- Effective retry seconds:
  - If the limiting bucket's `effectiveWindowKey === W`: `secondsUntilWindowEnd(now)` (existing helper, unchanged).
  - If `effectiveWindowKey > W`: compute milliseconds until the end of the effective UTC hour from the fixed-width key: parse `YYYY`, `MM`, `DD`, `HH`, end at `Date.UTC(Y, M-1, D, H+1)`, and return `Math.max(1, Math.ceil((endMs - now) / 1000))`. For example request `now = Date.UTC(2026,9,12,14,30)` and stored effective key `2026101215` ends at `Date.UTC(2026,9,12,16,0)` so retry is `5400`.
- On allowance, for each ref write `{ count: currentCount + 1, windowKey: effectiveWindowKey, expireAt }` where `expireAt` is `Timestamp.fromMillis(Math.max(now + CARD_SEARCH_QUOTA_RETENTION_MS, storedExpireAtMs ?? 0))`; thus a stale allowed request never shrinks an existing newer expiry and does not write a lower window key.
- Preserve single transaction, `tx.getAll` before writes, maxAttempts 10, typed store/limit errors, hashing/canonicalization, and Layer exports unchanged.

## Test cases

1. New emulator test `stale request charges the newer stored window instead of overwriting it`:
   - Seed old-hour uid/ip docs at `2026101214` limit values or use store at `NOW` then advance; precise setup: seed uid/ip for window `2026101214` at limit 60/600, then consume at `nextHour = Date.UTC(2026,9,12,15,0)` -> resets to count 1 each for `2026101215`; then call stale `consume({ ip, now: NOW, uid })` (captured 14:30) -> succeeds and docs become count 2 each, windowKey `2026101215` (not lowered), expireAt remains `nextHour + retention` (max preserved).
   - Then consume again at `nextHour` -> docs count 3 (not reset to 1), windowKey `2026101215`.
2. New emulator test `stale request denied by newer stored window uses newer-hour retry without writing`:
   - Seed uid doc count 60 and ip doc count 1 with `windowKey: "2026101215"` and a distinct expireAt `2026101215 + retention` (or `NOW + retention` distinct from stale write), then stale `consume({ ip, now: NOW, uid })` -> Left `CardSearchQuotaExceededError` bucket `uid`, `retryAfterSeconds: 5400`; both docs keep counts, `windowKey: "2026101215"`, and expireAt unchanged.
3. Existing 13 quota emulator tests stay passing, including F1-F4 fixes, hour reset, same-hour concurrency, IPv6 `/64` sharing, and pinned digests.
4. Existing logic/web/db tests stay passing; no behavior change for same-hour/older-window cases.

## Verification commands

- `bash scripts/with-firebase-emulators.sh pnpm --filter @pokedojo/db exec vitest run --config vitest.emulator.config.ts src/queries/card-search-quota-firestore.emulator.test.ts` -> 15 tests pass (new 2).
- `bash scripts/with-firebase-emulators.sh pnpm --filter @pokedojo/db test:integration` -> all emulator tests pass.
- `pnpm --filter @pokedojo/logic test` -> 682 pass.
- `pnpm --filter @pokedojo/db exec vitest run src/queries/card-function-search-live.test.ts src/queries/card-function-search.integration.test.ts` -> 49 pass.
- `pnpm --filter @pokedojo/db test` -> 372 pass.
- `pnpm --filter web exec vitest run app/features/card-search/quota-subject.server.test.ts app/features/card-search/card-search-route.test.ts app/features/card-search/card-search-route-response.test.ts` -> 30 pass.
- `pnpm --filter @pokedojo/scripts typecheck`, `pnpm --filter infra typecheck`, `pnpm lint`, `pnpm typecheck`, `pnpm test` -> pass.
- `git diff --check` clean; scope diff only quota store + emulator tests + docs/reports.

## Docs and generated updates

- Active plan/spec review-2; review-1 and base superseded; ticket #630 gets review-2 decision and fix records. No generated files.

## Rollback and stop points

- Revert quota store transaction change and test commit; no schema/data migration. Stop if same-hour/older-window existing tests regress, if denied requests write anything, or if `Retry-After` does not reflect effective newer window end.

## Open gaps

None.
