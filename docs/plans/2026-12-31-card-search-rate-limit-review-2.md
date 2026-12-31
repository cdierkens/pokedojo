---
title: Rate-limit paid Card Search queries across Cloud Run instances (review 2 plan amendment)
status: active
date: 2026-12-31
Supersedes: docs/plans/2026-12-31-card-search-rate-limit-review-1.md
---

# Rate-limit paid Card Search queries across Cloud Run instances (review 2 plan amendment)

## Ticket

- Ticket: https://github.com/cdierkens/pokedojo/issues/630
- Worktree branch: `fix/630-card-search-rate-limit`
- Worktree path: `.worktrees/fix-630-card-search-rate-limit`
- Prior plan: `docs/plans/2026-12-31-card-search-rate-limit-review-1.md` (status superseded; IPv6 `/64` amendment approved 2026-12-31).
- Review report: `docs/reports/review-change-630-round-2.report.json` (fail/revise, confidence 90; F1 hour-boundary stale-window race, F2-F4 test-only fixes already in `d047f3b`).
- Human decision: Chris replied "Follow recommendations" on 2026-12-31 approving the hour-boundary stale-window fix with the newer-window semantics.

## Problem

A request can capture `now` inside UTC hour H, then reach the Firestore quota transaction after another request has committed hour H+1 for the same bucket. The store currently treats any stored `windowKey` mismatch as an empty bucket: the stale request is allowed even when hour H was at its limit, then writes its own `windowKey` H and count 1 over the newer H+1 document. The next H+1 request sees the old key and resets again, so paid searches are undercounted across hour boundaries.

## Intended outcome

- Never write a lower `windowKey` than the stored document's newer hour.
- If a stored document has a newer `windowKey` than the request's captured hour, treat the stored newer window as the effective window for that bucket: read its stored count, enforce the same limits, and increment that count on allowance.
- Keep the existing behavior for same-hour, absent-doc, and older-stored-window cases: same hour reads stored count; older stored window or absent doc starts a fresh request-hour bucket at 0; next allowed write is 1.
- On a limit, use the effective window's end for `Retry-After` so a stale request limited by a newer stored window reports seconds until the end of that newer hour.
- On an allowed stale write, do not shrink an existing newer `expireAt`; use `max(existing expireAt, now + retention)`.
- Add emulator regression tests for stale allowed charging and stale limited retry, and keep all existing quota behavior unchanged.

## Scout evidence and reused pieces

- `packages/db/src/queries/card-search-quota-firestore.ts` `countForWindow` returns 0 on any mismatch and writes request `windowKey` unconditionally.
- `packages/db/src/queries/card-search-quota-firestore.emulator.test.ts` has hour-reset, concurrent same-hour, and denial tests; no stale-newer-window case exists.
- `secondsUntilWindowEnd`/`rateWindowKey` live in `packages/logic/src/tracker-sync/tracker-token-store.ts`; quota constants/errors and IPv6 subject canonicalization live in `packages/logic/src/card-function/quota.ts`.
- Reuse the existing transaction reading all snapshots before writes and the same typed error outcomes; no schema, collection, route, or UI change.

## Decisions

- Human-approved 2026-12-31 ("Follow recommendations"): stale request charges against the newer stored window rather than rejecting/retrying or overwriting it; never write a lower `windowKey`.
- Routine agent decisions: compare fixed-width `YYYYMMDDHH` keys lexicographically; use effective window count for both limit checks; compute retry seconds from effective window end; `expireAt` is `max(existing Timestamp ms, now + retention)` on allowed writes; no changes outside quota store/spec/tests.

## Rejected alternatives

- **Reject stale request with 429 or transaction error:** rejects a user request that should succeed when the newer bucket has room, or fails closed at the boundary; not chosen.
- **Accept race as documented limitation:** undercounts paid calls across the boundary and allows overwriting newer quota state; rejected.
- **Use request hour regardless of stored newer window:** current broken behavior; rejected.
- **Change route clock or pass wall clock into transaction:** unnecessary; effective-window comparison uses stored key and captured `now` deterministically in tests.

## Planning lenses

- **Lenses:** Data only (Firestore quota document window semantics and transaction dominance). No API, UI, or request extraction change.
- **Reused pieces:** quota store transaction/error patterns in `card-search-quota-firestore.ts`, `rateWindowKey`/`secondsUntilWindowEnd` helpers in logic, existing emulator harness and seed helper.
- **Missing shared pieces:** no new shared helper module required; add a small pure/private retry calculation for effective window key in the quota store spec, with logic tests only where existing helpers are touched. No shared quota abstraction across features.

## Verification and rollback

- Spec/plan challenges pass with 0 missing audits.
- New emulator tests fail before implementation and pass after; full quota emulator suite passes; logic/db/web/scripts/infra checks and full `pnpm lint`, `pnpm typecheck`, `pnpm test` pass.
- Rollback: revert the quota-store transaction commit and test commit; no migration/data rewrite. Existing documents with newer window keys are read normally by current code after revert (still has race, but no schema change).

## Open gaps

None.
