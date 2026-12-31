---
title: Cap session exchange JSON body with a streamed 16 KiB limit (review 3)
status: superseded
date: 2026-12-30
Supersedes: docs/specs/2026-12-30-session-json-cap-review-2.md
---

# Cap session exchange JSON body with a streamed 16 KiB limit (review 3)

## Source

- Ticket: https://github.com/cdierkens/pokedojo/issues/621
- Plan: `docs/plans/2026-12-30-session-json-cap-review-2.md` (status active; approved by Chris 2026-12-30)
- Review finding report: `docs/reports/review-change-621-round-3.report.json` (fail/escalate, confidence 90, accepted R3-F1 medium/fix routed write-plan and human)
- Human decision: Chris authorized the fourth cycle with server-layer early-response handling on 2026-12-30 ("follow your rec").
- Active prior spec: `docs/specs/2026-12-30-session-json-cap-review-2.md` (becomes `superseded` after this revision passes its challenge).
- Glossary and ADRs: None new. Existing ADR-0008 server-verified identity remains applicable and unchanged.

## Change summary

Preserve all approved behavior from review-2: 16 KiB session cap via `readCappedBytes`, 413/400 mappings, exact-limit 204 cookie, CSRF/content-type/method/DELETE behavior, verifier ordering, form/tracker error contracts, and no cookie/no-store changes.

Review-3 delta addresses continuing streaming clients. Add `MAX_BODY_DRAIN_MS = 5_000` and bounded drain/discard before too-large failure in both capped readers for streamed and declared `Content-Length` overflow, with optional `drainDeadlineMs` test seams. A client that finishes uploading within 5 seconds receives 413 after the server drains remaining bytes; on deadline expiry the readers cancel/close the stream and fail too-large without releasing a locked pending reader. A client that stops without ending waits the deadline and closes/resets without a guaranteed 413. A drain read error after overflow also fails the existing too-large error rather than unreadable/not-json. Extract the `apps/web/server.js` declared-length >8 MiB guard into `apps/web/server-request-guard.js` so it drains/discards `req` before sending 413 and destroys/closes on deadline/error; `server.js` imports it. Update tests: closed-stream helper adaptations plus short-deadline timeout/read-error tests for request-body and envelope; continuing 2 MiB chunked and declared streaming adapter tests; new Express/raw-HTTP guard tests including default >8 MiB options. No cap, error, cookie, schema, verifier, dependency, migration, flag, or reader-dedupe change.

## Code touchpoints

- `apps/web/app/lib/request-body.ts`
  - Import `Duration, Option` from `"effect"` as needed for timeout composition.
  - Export `const MAX_BODY_DRAIN_MS = 5_000;`.
  - Extend `readCappedBytes(request, limit, drainDeadlineMs = MAX_BODY_DRAIN_MS)` (optional third parameter; existing callers unchanged).
  - Add a drain effect/helper that reads and discards chunks from the stream reader until done or timeout using `Effect.timeoutOption(Duration.millis(drainDeadlineMs))` (or equivalent non-throwing timeout composition). On drained: call `reader.releaseLock()` in `Effect.sync`, then fail existing `RequestBodyError` `too-large` message `"Request body is too large"`. On timeout (`Option.none`): call `reader.cancel()` inside `Effect.tryPromise`/ignore (do not release a locked reader while a read is pending), then fail the same `too-large` error. A read rejection during drain after overflow is already detected maps to the same `too-large` error, not `unreadable`. Never store discarded chunks.
  - Declared overflow path: when declared `Content-Length` exceeds limit and `request.body` is non-null, get reader and drain/discard with the deadline before failing `too-large`; if `request.body` is null fail `too-large` directly. Streamed overflow path: on `next > limit`, discard the crossing chunk and the remaining stream via the same drain helper before failing; do not push crossing chunk.
  - Keep `readCappedFormData` and `requireFormData` signatures/behavior; they inherit the default deadline through `readCappedBytes`.

- `apps/web/app/features/tracker-sync/envelope.ts`
  - Mirror the same drain helper/`MAX_BODY_DRAIN_MS = 5_000` locally (keep duplicate reader until #625). Extend `readCappedBody(request, limit, drainDeadlineMs = MAX_BODY_DRAIN_MS)` optional third parameter.
  - Apply the same declared and streamed overflow drain/discard, timeout cancel, and read-error-to-too-large behavior, failing existing `PayloadTooLargeError({ limit })`; keep message/tag unchanged and discard chunks.

- Create `apps/web/server-request-guard.js` (plain ESM)
  - Export `MAX_DECLARED_BODY_BYTES = 8 * 1024 * 1024`, `MAX_GUARD_DRAIN_MS = 5_000`, and `createDeclaredLengthGuard({ maxBytes = MAX_DECLARED_BODY_BYTES, drainDeadlineMs = MAX_GUARD_DRAIN_MS } = {})`.
  - Returned Express middleware reads `const declared = Number(request.headers["content-length"] ?? "0")`; if `!Number.isFinite(declared) || declared <= maxBytes` call `next()` unchanged.
  - Over limit: create one-shot deadline timer for `drainDeadlineMs`; attach `request.once("end", onEnd)`, `request.once("error", onFail)`, `request.once("aborted", onFail)`; call `request.resume()` to discard bytes, with no data listener retention. On `end`: clear timer, remove other listeners, send `response.status(413).type("text/plain").send("Payload Too Large")` (matching the current guard response). On deadline or error/abort: clear timer, mark settled, destroy `request` and `response` and do not write a response (close/reset). Clean up listeners/timer on every terminal path.
  - `apps/web/server.js` imports `createDeclaredLengthGuard` and installs `app.use(createDeclaredLengthGuard())` before compression/static/routes, removing the local inline 8 MiB guard and duplicated `MAX_REQUEST_BODY_BYTES` local while preserving middleware order before `compression()`.

- `apps/web/app/lib/request-body.test.ts`
  - Update existing `"releases the stream without cancelling on streamed overflow"` stream to close after enqueuing the over-limit chunk (`controller.enqueue(...); controller.close()`), keeping assertions `Left` reason `too-large`, `cancelled === false`, `body.locked === false`. This is an adaptation/regression guard for the new drain-before-fail path; it is not claimed fail-first because current releaseLock code already passes it.
  - Replace/extend the declared-overflow deadline coverage with one `"bounds declared-overflow drain at the deadline and keeps too-large on drain read errors"` test containing two short-timer scenarios:
    1. Open `ReadableStream` with `cancel()` setting `cancelled = true` and `start(controller)` enqueueing an over-limit chunk without closing; call `readCappedBytes({ body, headers: new Headers({ "content-length": String(51) }) }, 50, 20)`; assert `Left` reason `too-large` and `cancelled === true`, completing quickly. This is fail-first: old declared shortcut never reads/cancels, leaving cancelled false.
    2. `ReadableStream` start enqueues over-limit chunk and schedules `controller.error(new Error("read failed"))` on a short timer (e.g., 5 ms), call `readCappedBytes` with a longer deadline (e.g., 100 ms); assert `Left` reason `too-large` (not `unreadable`).

- `apps/web/app/features/tracker-sync/envelope.test.ts`
  - Update existing `"releases the stream without cancelling on streamed overflow"` stream to `controller.close()` after enqueue; keep assertions `Left` `PayloadTooLargeError`, `cancelled === false`, `body.locked === false`. Adaptation/regression guard, not fail-first.
  - Add `"bounds declared-overflow drain at the deadline and keeps PayloadTooLargeError on drain read errors"` with two scenarios mirroring request-body: open cancel-hook stream with header `content-length: String(MAX_BODY_BYTES + 1)` and 20 ms deadline asserts `Left PayloadTooLargeError` and `cancelled === true` (fail-first because old declared shortcut never cancels); over-limit stream whose second read errors within a 100 ms deadline asserts `Left PayloadTooLargeError`.

- `apps/web/app/lib/auth/session-handler.adapter.test.ts`
  - Replace the incomplete-stopped chunked test with two continuing-writer tests sharing the existing server/spy/cleanup harness and fresh `agent: false` connections. Extend the client helper (Effect.async, bounded timeout) to write the exact body bytes in 512-byte chunks asynchronously respecting backpressure and call `request.end()` after the final chunk, with a generous client timeout of 10_000 ms. Keep `method: "POST"`, typed `DuplexRequestInit`, and `afterEach` cleanup.
  - Use one exact 2 MiB valid JSON body for both tests: `const raw = JSON.stringify({ idToken: "x".repeat(2 * 1024 * 1024 - 14) })`; assert `new TextEncoder().encode(raw).byteLength === 2 * 1024 * 1024`. Write exactly those bytes in 512-byte chunks (last chunk remainder), then `end()`.
  - Test 1 `"returns 413 for a continuing chunked upload that ends within the drain window and serves a fresh follow-up request"`: no `Content-Length` header; send the exact 2 MiB raw body in chunks with backpressure and `end()`; assert status 413, body `Payload Too Large`, `Cache-Control: no-store`, no `Set-Cookie`, verifier calls 0. Then fresh follow-up complete valid body asserts 204, cookie `session:alice`, calls 1.
  - Test 2 `"returns 413 for a declared streaming upload that ends within the drain window"`: same exact 2 MiB raw body in chunks with explicit `Content-Length: String(2 * 1024 * 1024)` equal to total bytes written and `end()`; assert status 413, body `Payload Too Large`, `Cache-Control: no-store`, no `Set-Cookie`, calls 0. No stopped-without-end assertion here; helper timeout tests cover that bound.

- Create `apps/web/app/lib/server-request-guard.test.ts`
  - `// @vitest-environment node`; import `MAX_DECLARED_BODY_BYTES`, `MAX_GUARD_DRAIN_MS`, and `createDeclaredLengthGuard` from `../../server-request-guard.js`; import Express, Node HTTP server/request, Effect, vitest; reuse Effect.async listen/close and `afterEach` cleanup pattern (destroy active requests/timers, close server) without `try/finally`/`new Promise`.
  - Test 1 `"locks guard limits and passes declared bodies at or under the limit to next"`: assert `MAX_DECLARED_BODY_BYTES === 8 * 1024 * 1024` and `MAX_GUARD_DRAIN_MS === 5_000`; install default `createDeclaredLengthGuard()`; route responds 204; client sends declared `Content-Length: 512` body; assert 204 and next handler called once.
  - Test 2 `"drains default over-8-MiB declared streaming body and returns 413"`: default `createDeclaredLengthGuard()`; client declares `Content-Length: String(8 * 1024 * 1024 + 1)` and writes exactly that many bytes in 64 KiB chunks with backpressure then `end()`; route increments `nextCalls` and responds 204; assert status 413, body `Payload Too Large`, content-type starts with `text/plain`, `nextCalls` 0, no client EPIPE; success drain uses default 5_000 ms deadline (generous).
  - Test 3 `"closes request when guard drain deadline expires"`: `createDeclaredLengthGuard({ maxBytes: 1024, drainDeadlineMs: 50 })`; client declares `Content-Length: 4096`, writes initial chunks without `end()`; wait with exact bound 1_000 ms for response/error/close; assert outcome is error/closed within that 1_000 ms bound, and next route not called; active request/server cleaned in `afterEach`.

- `apps/web/app/lib/auth/identity.server.test.ts`
  - Keep all 27 tests unchanged.

## Data and interface shapes

- New exported constants: `MAX_BODY_DRAIN_MS = 5_000` from `request-body.ts` and envelope.ts (same value; duplicate until #625); `MAX_DECLARED_BODY_BYTES = 8 * 1024 * 1024` and `MAX_GUARD_DRAIN_MS = 5_000` from `server-request-guard.js`.
- Optional deadline params: `readCappedBytes(request, limit, drainDeadlineMs = MAX_BODY_DRAIN_MS)`, `readCappedBody(request, limit, drainDeadlineMs = MAX_BODY_DRAIN_MS)`; guard options `{ maxBytes, drainDeadlineMs }` defaults above.
- Error contracts unchanged: `RequestBodyError` reason `too-large`, message `"Request body is too large"`; `PayloadTooLargeError({ limit })`; session 413 `Payload Too Large` with `Cache-Control: no-store`, no `Set-Cookie`, verifier calls 0; exact-limit session 204 cookie; malformed/schema 400; form/tracker mapping unchanged.
- Post-overflow drain outcomes: drained -> release lock and fail too-large; timeout -> cancel stream and fail too-large without releasing a locked pending reader; read error after overflow -> fail too-large (not unreadable/not-json). Guard: end -> 413; deadline/error/abort -> destroy req/res and close without guaranteed 413.
- Stopped-without-end waits deadline then close/reset without guaranteed 413. Same-socket keep-alive after early 413 out of contract; fresh follow-up required.
- No persistence, migration, dependency, flag, schema, cookie, or auth change.

## Test cases

1. Existing session 27 tests and existing bounded-reader tests stay green apart from the two updated closed-stream helper streams. The closed-stream updates are adaptations/regression guards for the new drain path, not fail-first claims.
2. `request-body.test.ts` declared-overflow test with 20 ms deadline: `Left too-large`, cancel spy true, completes quickly (fail-first because old declared shortcut never reads/cancels, leaving cancelled false). Drain read error after overflow: `Left too-large` not `unreadable`. Closed-stream overflow adaptation: `Left too-large`, cancel spy false, `body.locked` false.
3. `envelope.test.ts` declared-overflow test with 20 ms deadline: `Left PayloadTooLargeError`, cancel spy true, completes quickly (fail-first). Drain read error: `Left PayloadTooLargeError`. Closed-stream adaptation: `Left PayloadTooLargeError`, cancel spy false, `body.locked` false.
4. `session-handler.adapter.test.ts` continuing chunked exact 2 MiB JSON writer ending within the 5_000 ms drain deadline: client receives 413/no-store/no cookie/calls 0 (pre-fix fails EPIPE), fresh follow-up 204/cookie/calls 1. Continuing declared `Content-Length: 2_097_152` exact 2 MiB writer ending within window: 413/no-store/no cookie/calls 0 (pre-fix fails EPIPE). Client timeout 10_000 ms, no tight success margin.
5. `server-request-guard.test.ts`: constants locked; default guard passes declared 512 bytes to 204/nextCalls 1; default guard drains declared 8 MiB + 1 byte streaming body to 413 text/plain `Payload Too Large`/nextCalls 0 without EPIPE; injected 1_024-byte limit with 50 ms deadline closes an open declared 4_096-byte body within exact 1_000 ms wait, nextCalls 0.

Targeted test counts: request-body 7, envelope 24, identity 27, adapter 2, guard 3 = 63 tests passing total.

## Verification commands

Run from ticket worktree `fix/621-session-json-cap`:

- `pnpm --filter web exec vitest run app/lib/request-body.test.ts app/features/tracker-sync/envelope.test.ts app/lib/auth/identity.server.test.ts app/lib/auth/session-handler.adapter.test.ts app/lib/server-request-guard.test.ts`: expect 63 tests passing.
- `pnpm lint`: expect all workspace lint tasks pass; plain JS guard module lint clean.
- `pnpm typecheck`: expect all workspace typecheck tasks pass (allowJs includes guard test import).
- `pnpm test`: expect all workspace tests pass with no new failures; expected web 99 files / 831 tests (full repo 3481).

No deploy, migration, E2E, or compiled server build required; ticket Manual QA sign-in/sign-out remains release-stage.

## Docs and generated updates

None. No current-state docs, generated files, glossary terms, ADRs, or release notes change.

## Rollback and stop points

- Rollback: revert the review-3 reader/guard/test commits on `fix/621-session-json-cap`; no data, migration, config, flag, or deployment change.
- Stop and return to planning if 5-second drain cannot deliver continuing-writer 413 in adapter/guard tests, if timeout seams are not deterministic under tests, if plain JS guard extraction breaks lint/typecheck or requires broader `server.js` adapter changes, or if existing caps/errors/cookies/auth behavior must change. Stopped/over-deadline close behavior is explicit and not a stop point.

## Open gaps

None.
