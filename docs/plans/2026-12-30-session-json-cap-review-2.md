---
title: Cap session exchange JSON body with a streamed 16 KiB limit (review 2 plan amendment)
status: active
date: 2026-12-30
Supersedes: docs/plans/2026-12-30-session-json-cap-review-1.md
---

# Cap session exchange JSON body with a streamed 16 KiB limit (review 2 plan amendment)

## Ticket

- Ticket: https://github.com/cdierkens/pokedojo/issues/621
- Prior plan: `docs/plans/2026-12-30-session-json-cap-review-1.md` (active, approved 2026-12-30; remains in force except for the deltas below).
- Review finding: `docs/reports/review-change-621-round-3.report.json` (fail/escalate, confidence 90, `fix-loop-cap`; accepted R3-F1 medium/fix routed to write-plan and human).
- Human decision: Chris authorized a fourth cycle with server-layer early-response handling on 2026-12-30 ("follow your rec").
- Problem: after review-1 made both capped readers release their streams without cancelling, clients that **keep writing** a large over-limit body can still lose the 413 response. The handler returns 413 and the server finishes, but the socket closes with unread request data while the client is still writing; continuing raw chunked 2 MiB / 512-byte-chunk writers and declared `Content-Length` 2 MiB streaming writers often observe `EPIPE` before any response. Browser `fetch` and clients that stop at overflow receive 413, memory stays bounded, and the verifier never runs, but the public 413 contract still fails for continuing streaming clients. The `server.js` declared-length guard above 8 MiB has the same early-close risk because it returns 413 before reading the body.
- Intended outcome: continuing chunked and declared-length writers that finish uploading within the bounded 5-second drain window receive HTTP 413 `Payload Too Large` on `/auth/session` (and capped form/tracker routes via the same readers). Remaining request bytes are drained/discarded before failing too-large, memory stays bounded at the configured cap, existing statuses/messages/headers/cookies/verifier ordering are preserved, and a slow or infinite upload is cut off at the drain deadline instead of holding the connection indefinitely.
- Done criteria:
  - Both capped readers drain the remaining request body (discarding chunks, not buffering) before failing their existing too-large error, for streamed overflow and declared `Content-Length` overflow, using `MAX_BODY_DRAIN_MS = 5_000` and injectable optional deadline parameters.
  - `apps/web/server.js` declared-length >8 MiB guard uses an extracted importable module that drains/discards request bytes up to the same 5-second deadline before returning 413, and destroys/closes on deadline/error.
  - Adapter tests prove continuing chunked and declared-length 2 MiB streaming clients that write to completion/end within the 5-second window receive 413 `Payload Too Large`, `Cache-Control: no-store`, no `Set-Cookie`, and zero verifier calls; exact-limit 204 and fresh-connection follow-up remain covered.
  - A client that stops after overflow without ending is explicitly defined as waiting for the drain deadline and then being closed/reset without a guaranteed 413; deterministic timeout tests with short injected deadlines cover request-body, tracker envelope, and server guard instead of making the adapter test wait five seconds.
  - Drain deadline behavior, start point, and expiry action are deterministic and covered by timeout tests for all three drain paths; no reader lock is released while a read is pending.
  - Target tests plus `pnpm lint`, `pnpm typecheck`, `pnpm test` pass; fresh review round 4 passes.
  - Worktree remains `fix/621-session-json-cap` at `.worktrees/fix-621-session-json-cap`.
- Prior plan scope remains in force except for bounded drain-before-response in both readers, the `server.js` declared-length guard module, continuing-writer adapter coverage, injectable deadline seams and deterministic timeout tests.

## Scope and non-goals

In scope:

- `apps/web/app/lib/request-body.ts`: export `MAX_BODY_DRAIN_MS = 5_000`; extend `readCappedBytes(request, limit, drainDeadlineMs = MAX_BODY_DRAIN_MS)` (optional third parameter, no new required callers) and internal drain helper to consume/discard remaining bytes up to end or deadline for both streamed and declared overflow, then fail existing `RequestBodyError` `too-large`. `readCappedFormData`/`requireFormData` keep default deadline.
- `apps/web/app/features/tracker-sync/envelope.ts`: duplicate `MAX_BODY_DRAIN_MS = 5_000` and optional third `drainDeadlineMs` parameter on `readCappedBody`; same bounded discard behavior, failing existing `PayloadTooLargeError`.
- New `apps/web/server-request-guard.js` (plain ESM) exporting `createDeclaredLengthGuard({ maxBytes = 8 * 1024 * 1024, drainDeadlineMs = 5_000 } = {})`: Express middleware checks declared `Content-Length`; over `maxBytes` it discards request bytes until `end` or deadline, sends 413 `Payload Too Large` text/plain on clean drain, destroys request/response on deadline or error; at or under `maxBytes` calls `next()` unchanged. `apps/web/server.js` imports and installs this guard in place of its inline check.
- Tests: update `request-body.test.ts` and `envelope.test.ts` closed-stream overflow tests (cancel false/locked false) plus short-deadline never-ending-stream timeout tests; update `session-handler.adapter.test.ts` to continuing 2 MiB chunked and declared streaming writers that end within the window; add `apps/web/app/lib/server-request-guard.test.ts` using Express 5 and raw HTTP for declared >8 MiB drain 413 and short-deadline close.
- Spec revision under `docs/specs/2026-12-30-session-json-cap-review-3.md` (next unused review number) and reports.

Non-goals:

- Changing any cap value, error status/message, header, cookie, schema, verifier ordering, or authentication behavior.
- New dependencies, migrations, feature flags, generated files, or reader dedupe (#625 remains the dedupe home).
- Guaranteeing 413 to an upload that cannot finish within the 5-second drain deadline; that path stops reading/closes and is explicitly outside the 413 guarantee.
- Changing Cloud Run or proxy timeouts.

## Behavior and systems model

- **Declared overflow (handlers):** when declared `Content-Length` exceeds the route cap, both readers read and discard the request body (without buffering) until end or the drain deadline, then fail their existing too-large error. A client that ends within the window receives the existing 413 `Payload Too Large` after the body is drained.
- **Streamed overflow (handlers):** when accumulated bytes cross the cap, stop retaining chunks, continue reading and discarding remaining bytes until end or deadline, then fail too-large. Memory holds at most the capped prefix already read; discarded chunks are not stored.
- **Drain deadline:** `MAX_BODY_DRAIN_MS = 5_000` (5 seconds) in both readers and the guard. The deadline starts when overflow is detected (first chunk crossing the cap for streamed overflow, or the declared `Content-Length` check for declared overflow). On drain completion, release the reader lock and fail too-large. On deadline expiry, cancel/close the stream (readers) or destroy `req`/`res` (guard) and fail/close; do not release a reader while `read()` is pending. Behavior beyond the deadline is close/reset, not guaranteed 413.
- **Stopped without end:** a client that sends past the cap and stops writing without ending stays in drain until the 5-second deadline, then is closed/reset without a guaranteed 413. This is not an adapter 413 test; deterministic timeout tests use short injected deadlines (`drainDeadlineMs`) to prove the bound for readers and guard.
- **`server.js` guard:** `createDeclaredLengthGuard` checks declared length; over 8 MiB it drains/discards `req` until end or deadline, then sends 413 on end or destroys on deadline/error; it never forwards over-limit declared bodies to React Router. Requests at or below 8 MiB call `next()` unchanged.
- **Existing contracts unchanged:** session 413/no-store/no `Set-Cookie`/verifier zero calls; 400 malformed/schema messages; exact 16 KiB accepted 204 with cookie; form `requireFormData` 413/400; tracker `PayloadTooLargeError` 413 JSON mapping; CSRF/content-type/method/DELETE behavior.
- **Connections:** same-socket keep-alive reuse after early 413 is still not guaranteed or asserted; follow-up usability uses fresh connections.

## Approach and tradeoffs

Chosen approach: drain/discard remaining request bytes before completing the too-large failure, bounded by a 5-second deadline, in the shared capped readers and the extracted `server.js` declared-length guard. Exploratory planning probes with the real handler adapter showed: current immediate 413 yields `EPIPE` for continuing 2 MiB chunked/declared writers; draining the stream reader to end before responding yielded 413 in 5/5 chunked and 5/5 declared runs; background drain plus immediate response still yielded `EPIPE`; `req.resume()` with the adapter pump attached timed out 5/5 because the pump pauses the request; a raw declared >8 MiB guard probe drained to 413 in 3/3 runs versus intermittent `EPIPE` when responding immediately. Those probes were exploratory and are not committed artifacts; the committed verification record is the fail-first continuing-writer adapter tests and guard drain test in Slice 1.

Tradeoffs and risks:

- Draining makes 413 delivery depend on the client finishing within 5 seconds. That adds latency for oversized uploads but keeps memory capped and makes 413 reliable for finite continuing uploads; slow/infinite or stopped uploads are closed at 5 seconds.
- Discarding chunks not buffering preserves memory bounds; no background drain continues after failure.
- Shared readers affect form and tracker routes as well as session; full tests must stay green.
- `server.js` is plain JS/Express; extracting the guard into an importable ESM module lets tests run it in Express and raw HTTP without starting the server build. The module must preserve the existing 8 MiB threshold and 413 response.

Rejected alternatives:

- **Response-immediate with `req.resume()` from middleware:** adapter `StreamPump` pauses the request; probe timed out and middleware cannot reliably drain after React Router wraps `req`.
- **Background drain plus immediate response:** probe still produced EPIPE for most continuing writers; rejected.
- **Cancel on overflow:** destroys the adapter request and guarantees reset; rejected in review 1.
- **Narrowing the contract to stopped/fetch clients:** human chose server-layer/full reliability; rejected.
- **Unbounded drain:** slow/infinite uploads could hold connections indefinitely; bounded 5-second deadline chosen instead.
- **Blocking/capping at Cloud Run or proxy:** outside repo control and does not fix local/test behavior.

## Decisions

Settled with the human:

- On 2026-12-30 Chris authorized a fourth fix cycle with server-layer early-response handling, choosing bounded discard/drain over narrowing the contract or deferring.
- Existing 16 KiB session cap, error contract, cookie/auth behavior, and keep-alive fresh-connection boundary remain in force.

Recorded by the agent (routine/reversible):

- Drain deadline is `MAX_BODY_DRAIN_MS = 5_000` (5 seconds), starting at overflow detection/declared check; expiry cancels/closes the request and fails too-large without releasing a locked pending reader.
- Optional `drainDeadlineMs` parameters on `readCappedBytes` and `readCappedBody`, and `drainDeadlineMs` option on `createDeclaredLengthGuard`, are the deterministic test seams for all three paths.
- Choose drain-before-response from exploratory probes; discard chunks without buffering; no background drain.
- Extract declared-length guard to `apps/web/server-request-guard.js` with Express/raw-HTTP tests; `server.js` keeps minimal wiring.
- Update adapter test to continuing 2 MiB chunked and declared writers that finish within 5 seconds; stopped-without-end is covered by short-deadline timeout tests, not a 5-second adapter wait.
- Leave reader dedupe and Cloud Run/proxy changes out of scope.

## Repo facts

- `apps/web/app/lib/request-body.ts:15-35` `readChunks` currently releaseLocks and fails immediately on streamed overflow; `:37-54` `readCappedBytes` rejects declared > limit before reading; `:56-83` shared form callers.
- `apps/web/app/features/tracker-sync/envelope.ts:86-106` duplicate `readChunks` releaseLocks immediately on overflow; `:109-124` `readCappedBody` rejects declared > limit before reading; used by `receive-battle-log.ts:119`.
- `apps/web/server.js:16-23` declared `Content-Length` > `MAX_REQUEST_BODY_BYTES` guard sends 413 immediately without draining; `:27` React Router Express adapter.
- `apps/web/app/lib/auth/session-handler.adapter.test.ts` currently writes chunks past 16 KiB and stops/waits with a 2-second timeout; this masks continuing writers and must be replaced by continuing 2 MiB chunked/declared writers that end within the window.
- Installed `@react-router/node@8.3.1` `createReadableStreamFromReadable(req)` `StreamPump` attaches data/end listeners and pauses on enqueue; cancel destroys req.
- Exploratory probe outcomes used to choose drain-before-response: immediate/background response yielded EPIPE; drain to end before 413 yielded 413 5/5 chunked and 5/5 declared; `req.resume()` with pump attached timed out 5/5; raw server guard drain yielded 413 3/3 declared 9 MiB versus intermittent EPIPE immediate. These are not committed artifacts; Slice 1 failing tests are the verification record.
- Existing targeted counts before this amendment: request-body 6, envelope 23, identity 27, adapter 1 = 57; full web 98 files / 825 tests; full repo 3475 tests last green.

## Planning lenses

- **Lenses:** API (HTTP request body early-response behavior through the Node/Express adapter and shared capped readers, plus server guard). UI and data lenses are not selected because no component, styling, persistence, or migration changes.
- **Reused pieces:** `readCappedBytes`/`readCappedFormData`/`RequestBodyError`, duplicate tracker `readChunks`/`readCappedBody`/`PayloadTooLargeError`, `createReadableStreamFromReadable` adapter test, existing `server.js` Express guard, `request-body.test.ts`, `envelope.test.ts`, `identity.server.test.ts`, and adapter test harness.
- **Missing shared pieces:** new `apps/web/server-request-guard.js` importable guard module mapped to Slice 1 with tests; justified because `server.js` starts the server/build and cannot be unit-tested directly, and the guard needs drain/timeout behavior tests. Reader dedupe remains #625.

## Slices

### Slice 1: Drain remaining request bytes before 413 and cover continuing writers

- **Value:** Continuing chunked and declared-length streaming clients that finish writing within 5 seconds receive HTTP 413 `Payload Too Large` instead of `EPIPE`/`ECONNRESET`, across session, form, tracker, and the server's 8 MiB declared guard, with memory still capped and slow/stopped uploads bounded at 5 seconds.
- **Scope:** `apps/web/app/lib/request-body.ts`, `apps/web/app/features/tracker-sync/envelope.ts`, `apps/web/server.js`, new `apps/web/server-request-guard.js`, tests in `request-body.test.ts`, `envelope.test.ts`, `session-handler.adapter.test.ts`, new `server-request-guard.test.ts`.
- **Behavior and failure paths:** Declared and streamed overflow drain/discard remaining bytes within deadline then fail existing too-large error; handler maps to 413 with no-store/no cookie/verifier 0; exact limit 204; malformed/schema 400; server guard >8 MiB drains then 413 on end, destroys/closes on deadline/error; deadline expiry cancels/closes and fails too-large without releasing locked reader; stopped-without-end waits deadline then closes/reset without guaranteed 413; no background drain.
- **Acceptance criteria:** All three too-large paths (request-body, tracker envelope, server guard) drain/discard rather than return immediately; continuing 2 MiB chunked and declared streaming adapter tests that end within 5s assert 413/no-store/no cookie/verifier 0 and fresh follow-up 204; helper closed-stream tests assert cancel false/locked false; deterministic short-deadline timeout tests for request-body, envelope, and guard assert bounded failure/close; server guard Express/raw-HTTP drain test asserts 413 for declared >8 MiB; updated targeted suites pass with exact new counts pinned in the review-3 spec (the pre-amendment 57 targeted tests remain the baseline, except the replaced incomplete-chunked adapter expectation), and full checks pass; fresh review round 4 passes.
- **Verification:** targeted `pnpm --filter web exec vitest run app/lib/request-body.test.ts app/features/tracker-sync/envelope.test.ts app/lib/auth/identity.server.test.ts app/lib/auth/session-handler.adapter.test.ts app/lib/server-request-guard.test.ts` (exact counts pinned in review-3 spec), then `pnpm lint`, `pnpm typecheck`, `pnpm test`; fresh review round 4.
- **Docs updates:** None beyond updated plan/spec/review reports.
- **Depends on:** Approved review-2 plan amendment and approved active review-3 spec.
- **Rollback or stop:** Revert slice commits; no data/migration/config/flag/deploy change. Stop and return to planning if bounded drain cannot deliver 413 for continuing writers within deadline, if deterministic timeout seams cannot be built, or if changes to server.js require broader adapter work.

## Risks and stop points

- **Drain deadline tradeoff:** finite uploads slower than 5 seconds or clients that stop without ending are closed/reset without guaranteed 413; this is explicit and tested with short-delayed timeout seams. Adapter tests use fast local 2 MiB continuing writers that end within the window.
- **Stopped-without-end behavior changes:** the current incomplete-chunked adapter test no longer expects immediate 413; it is replaced by continuing writers plus short-deadline timeout tests. Document this in spec/report.
- **`server.js` plain JS/Express:** extraction must preserve existing 8 MiB threshold and lint/typecheck clean; if module/test seams require broader server changes, stop and return to planning.
- **Shared reader blast radius:** form/tracker routes inherit drain; full tests must pass and error tags unchanged.
- **Early response reliability:** exploratory probes show immediate/background/resume fail and drain-before-response works; review round 4 must re-verify continuing writers through committed adapter tests.
- **Stop points:** return to planning if any continuing-writer test still sees EPIPE/timeout within the drain window, if timeout behavior cannot be bounded deterministically, or if server-layer extraction requires changing response/auth contracts.

## Open questions

None.
