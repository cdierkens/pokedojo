---
title: Cap session exchange JSON body with a streamed 16 KiB limit (review 4)
status: active
date: 2026-12-30
Supersedes: docs/specs/2026-12-30-session-json-cap-review-3.md
---

# Cap session exchange JSON body with a streamed 16 KiB limit (review 4)

## Source

- Ticket: https://github.com/cdierkens/pokedojo/issues/621
- Plan: `docs/plans/2026-12-30-session-json-cap-review-2.md` (status active; approved by Chris 2026-12-30)
- Review finding report: `docs/reports/review-change-621-round-4.report.json` (partial/revise, confidence 90)
- Findings addressed: R4-F1 medium/fix test client helpers can pass early 413 without finishing upload; R4-F2 low/fix guard exact maxBytes boundary untested; R4-F3 low/fix helper deadline tests lack elapsed bounds and read-error vs timeout distinction.
- Routing: findings are test-only and stay within approved plan behavior; no new human approval required under review-fix revision rules.
- Active prior spec: `docs/specs/2026-12-30-session-json-cap-review-3.md` (becomes `superseded` after this revision passes its challenge).
- Glossary and ADRs: None new. Existing ADR-0008 server-verified identity remains applicable and unchanged.

## Change summary

Preserve all approved behavior from review-3: 16 KiB session cap, 5-second bounded drain/discard before too-large failure in both readers and server guard, optional drainDeadlineMs seams, stopped-without-end close behavior, adapter continuing writers, guard defaults/tests, and existing auth/error contracts.

Review-4 delta is tests only:
- Fix the adapter and guard client helpers so a response arriving early never stops the writer or destroys the request before the full body is written and `end()` called. Track uploaded bytes, upload completion (`finish`), and response completion separately; settle success only after both response end and full upload completion; surface write/response errors and timeouts; assert every successful 413 response test wrote the full declared/chunked body.
- Add an exact-maxBytes guard boundary test using injected `maxBytes: 1024` and a declared 1024-byte body expecting 204 and `nextCalls` 1.
- Add generous elapsed-time assertions to both helper deadline tests (short injected deadlines) and assert `cancelled === false` in the read-error scenario so the read-error branch is distinguished from deadline cancel/timeout.

No production code changes are expected in this revision.

## Code touchpoints

- `apps/web/app/lib/auth/session-handler.adapter.test.ts`
  - Change `send` helper state to track `uploadedBytes`, `uploadDone` (set on request `"finish"` after `request.end()`), `responseOutcome` (set on response `"end"`), and errors/timeouts. Do not call `request.destroy()` in response handlers; response handlers only store complete response data/status/headers. Keep writing chunks and calling `request.end()` to completion even after any response event; if request write/error occurs while uploading, settle as error. Settle the Effect outcome as response success only once both `uploadDone` is true and `responseOutcome` exists; if timeout fires before both, settle timeout; on final settle clear timer and clean up/destroy request.
  - Include `uploadedBytes` in the outcome on response and error paths. Assert `outcome.uploadedBytes === MAX_UPLOAD_BYTES` (2,097,152) for both continuing-writer tests, and assert follow-up uploaded bytes equal its body byte length.
  - Keep exact 2 MiB JSON body, 512-byte chunks with backpressure, `Content-Length` matching total, 10_000 ms client timeout, `agent: false`, `method: "POST"`, and afterEach cleanup.

- `apps/web/app/lib/server-request-guard.test.ts`
  - Apply the same helper state model to `sendDeclared`: keep writing chunks after a response arrives; mark `uploadDone` on request `"finish"` when `options.end` is true and `request.end()` called; settle response success only after both upload completion and response end; include `uploadedBytes`; destroy only on final settle/timeout/error. For `options.end === false` (deadline test), upload is never complete; response success must not settle; error/close or timeout settles as error/timeout.
  - Assert `outcome.uploadedBytes === body.byteLength` for under-limit, exact-limit, and default over-8-MiB response tests.
  - Add test `"passes declared body exactly at the maxBytes boundary to next"`: server guard `createDeclaredLengthGuard({ maxBytes: 1024, drainDeadlineMs: 1_000 })`, route responds 204 after draining request; client declares `Content-Length: 1024` and writes exactly 1024 bytes then ends; assert status 204, `uploadedBytes === 1024`, `nextCalls === 1`. This catches `<=` vs `<` off-by-one.
  - Keep constants lock/default under-limit 512, default over-8-MiB+1 streaming drain 413, and injected 50 ms open-body deadline close within 1_000 ms, with 10_000 ms client timeout on response tests and 1_000 ms wait on deadline test.

- `apps/web/app/lib/request-body.test.ts`
  - In `"bounds declared-overflow drain at the deadline and keeps too-large on drain read errors"`, record `const started = Date.now()` around each scenario. For the 20 ms timeout scenario assert `Left` `too-large`, `cancelled === true`, and elapsed time `< 1_000` ms (generous bound). For the read-error scenario, use a separate stream with `cancel()` setting `readCancelled = true`, erroring after 5 ms under 100 ms deadline; assert `Left` `too-large`, `readCancelled === false`, elapsed `< 90` ms (strictly below the 100 ms deadline, proving the 5 ms read error was handled rather than swallowed until timeout), and `failing.locked === false` (read-error path calls releaseLock; timeout path leaves the stream locked).

- `apps/web/app/features/tracker-sync/envelope.test.ts`
  - Apply the same elapsed and cancel-hook assertions to `"bounds declared-overflow drain at the deadline and keeps PayloadTooLargeError on drain read errors"`: timeout scenario `cancelled === true`, elapsed `< 1_000` ms; read-error scenario `readCancelled === false`, elapsed `< 90` ms (below the 100 ms deadline), `failing.locked === false`, `Left PayloadTooLargeError`.

- `apps/web/app/lib/request-body.ts`, `apps/web/app/features/tracker-sync/envelope.ts`, `apps/web/server-request-guard.js`, `apps/web/server.js`, and `apps/web/app/lib/auth/identity.server.test.ts`
  - No production changes expected; existing implementation must continue to satisfy review-3 drain/guard contracts and 27 identity tests.

## Data and interface shapes

- Test helper outcomes include `uploadedBytes` alongside response/error/timeout outcomes; no production interface changes.
- Adapter and guard helpers must settle response success only after full upload completion plus response end; otherwise error or timeout.
- Guard boundary condition remains `declared <= maxBytes` -> `next()`, `declared > maxBytes` -> drain/413; exact equality test added.
- Existing constants/contracts unchanged: `MAX_BODY_DRAIN_MS = 5_000` readers; `MAX_DECLARED_BODY_BYTES = 8 * 1024 * 1024`, `MAX_GUARD_DRAIN_MS = 5_000`; reader error/session/guard responses unchanged.
- No persistence, dependency, flag, schema, cookie, or auth change.

## Test cases

1. Existing behavior/auth/security contracts stay covered: identity 27; reader closed-stream adaptations; continuing 2 MiB chunked/declared adapter writers; guard default >8 MiB drain, under-limit, timeout.
2. Adapter Test 1 and Test 2 now fail if response arrives before upload finishes and writer stops early: helper continues all 512-byte chunks and `end()`, asserts `uploadedBytes === 2_097_152` on both 413 outcomes, and follow-up uploaded bytes equal body length. Early 413 with socket close surfaces write error rather than pass.
3. Guard helper test under-limit (512/default), new exact-boundary (1024/maxBytes 1024 -> 204/nextCalls1), default >8 MiB+1 (413/nextCalls0), and 50 ms deadline open incomplete body (error/closed within 1_000 ms/nextCalls0) all assert `uploadedBytes` matches bytes written for completed uploads.
4. Request-body helper timeout scenario asserts `Left too-large`, `cancelled true`, elapsed <1_000 ms; read-error scenario asserts `Left too-large`, `readCancelled false`, elapsed <90 ms (before 100 ms deadline), `failing.locked === false`.
5. Envelope helper timeout scenario asserts `Left PayloadTooLargeError`, `cancelled true`, elapsed <1_000 ms; read-error scenario asserts `Left PayloadTooLargeError`, `readCancelled false`, elapsed <90 ms, `failing.locked === false`.

Targeted test counts: request-body 7, envelope 24, identity 27, adapter 2, guard 4 = 64 tests passing total.

## Verification commands

Run from ticket worktree `fix/621-session-json-cap`:

- `pnpm --filter web exec vitest run app/lib/request-body.test.ts app/features/tracker-sync/envelope.test.ts app/lib/auth/identity.server.test.ts app/lib/auth/session-handler.adapter.test.ts app/lib/server-request-guard.test.ts`: expect 64 tests passing.
- `pnpm lint`: expect all workspace lint tasks pass.
- `pnpm typecheck`: expect all workspace typecheck tasks pass.
- `pnpm test`: expect all workspace tests pass with no new failures; expected web 99 files / 832 tests (full repo 3482).

No deploy, migration, E2E, compiled server build, or production source change required; ticket Manual QA sign-in/sign-out remains release-stage.

## Docs and generated updates

None. No current-state docs, generated files, glossary terms, ADRs, or release notes change.

## Rollback and stop points

- Rollback: revert the review-4 test-only commit on `fix/621-session-json-cap`; no production, data, migration, config, flag, or deployment change.
- Stop and return to planning if any test fix requires production code change, if helper completion semantics cannot be made deterministic without banned Promise/assert patterns, if counts/suite expectations drift, or if existing caps/errors/cookies/auth behavior must change.

## Open gaps

None.
