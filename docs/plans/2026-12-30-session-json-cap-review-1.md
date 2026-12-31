---
title: Cap session exchange JSON body with a streamed 16 KiB limit (review 1 plan amendment)
status: superseded
date: 2026-12-30
Supersedes: docs/plans/2026-12-30-session-json-cap.md
---

# Cap session exchange JSON body with a streamed 16 KiB limit (review 1 plan amendment)

## Ticket

- Ticket: https://github.com/cdierkens/pokedojo/issues/621
- Prior plan: `docs/plans/2026-12-30-session-json-cap.md` (approved; remains in force except for the deltas below).
- Review finding: `docs/reports/review-change-621-round-2.report.json` (fail/revise, confidence 93, accepted R2-F1 medium/fix routed to write-plan and human).
- Human decision: Chris approved the **expand shared fix** option on 2026-12-30, authorizing this plan amendment.
- Problem: `readCappedBytes` calls `reader.cancel()` when a streamed body crosses its limit (`apps/web/app/lib/request-body.ts:25-28`). Under the production Express adapter, `createReadableStreamFromReadable(req)` wraps the incoming Node request and `StreamPump.cancel` calls `this.stream.destroy(reason)`. A chunked POST over 16 KiB to `/auth/session` therefore destroys the request socket before the handler's 413 `Payload Too Large` response is written, so the client sees `ECONNRESET` instead of 413. The declared `Content-Length` path still returns 413, memory stays bounded, and the verifier is never called. The tracker-sync duplicate reader (`apps/web/app/features/tracker-sync/envelope.ts:86-104`) uses the same cancel pattern, and form routes using `readCappedBytes` are exposed to the same failure.
- Intended outcome: Chunked over-limit requests to `/auth/session` and other web routes using the capped readers receive HTTP 413 `Payload Too Large` through the Node/Express adapter instead of a connection reset. Overflow handling releases the reader without destroying the underlying request stream, keeps the same `RequestBodyError` `too-large` and `PayloadTooLargeError` error contract, keeps memory bounded at the configured limit, and preserves existing declared-over-limit 413, exact-limit 204, malformed/schema 400, CSRF/cookie, and verifier ordering behavior.
- Done criteria:
  - Neither `apps/web/app/lib/request-body.ts` nor `apps/web/app/features/tracker-sync/envelope.ts` calls `reader.cancel()` on streamed overflow; both release the reader lock and fail with their existing too-large error.
  - New `apps/web/app/lib/auth/session-handler.adapter.test.ts` proves the client receives 413 `Payload Too Large` from `/auth/session` through the Node/Express stream wrapper (`createReadableStreamFromReadable(req)`). It sends a streaming chunked HTTP request by writing chunks incrementally past 16 KiB while keeping the upload incomplete, with no `Content-Length` header; it must fail before the fix with client `ECONNRESET` or a destroyed request stream, and pass after the fix with status 413, `Cache-Control: no-store`, no `Set-Cookie`, and zero verifier calls. A follow-up request on a fresh connection then succeeds to prove the server remains usable; same-socket keep-alive reuse after early 413 is out of contract.
  - Helper-level regression coverage proves streamed overflow does not invoke a stream's cancel/destroy hook for both `readCappedBytes` and tracker-sync `readCappedBody`.
  - Target tests plus `pnpm lint`, `pnpm typecheck`, and `pnpm test` pass; a fresh review round 3 passes.
  - Worktree remains `fix/621-session-json-cap` at `.worktrees/fix-621-session-json-cap`.
- Prior plan scope remains in force except for the shared reader cancellation delta, the adapter-shaped test, and tracker-sync reader coverage in this amendment.

## Scope and non-goals

In scope:

- `apps/web/app/lib/request-body.ts`: stop cancelling the request stream on streamed overflow in the shared chunk reader; release the reader and keep the existing `RequestBodyError` `too-large` failure.
- `apps/web/app/features/tracker-sync/envelope.ts`: apply the same release-not-cancel overflow behavior to `readCappedBody` over its duplicate `readChunks`, keeping `PayloadTooLargeError`.
- Regression tests in `apps/web/app/lib/request-body.test.ts` and `apps/web/app/features/tracker-sync/envelope.test.ts` for non-destroying streamed overflow; existing `apps/web/app/lib/auth/identity.server.test.ts`; and new `apps/web/app/lib/auth/session-handler.adapter.test.ts` proving client-visible 413 on a chunked streaming upload through the Node/Express stream wrapper, plus a fresh-connection follow-up request.
- Spec revision paths under `docs/specs/2026-12-30-session-json-cap-review-2.md` (or next unused review number) and reports.

Non-goals:

- Changing `apps/web/server.js` middleware, deployment, firewall, or proxy limits.
- Changing any cap value, error status, error text, header, cookie behavior, or schema.
- Deduplicating the two capped readers (#625 remains the dedupe home) or changing form/tracker response APIs.
- Adding dependencies, migrations, flags, generated files, or unrelated cleanup.

## Behavior and systems model

- **Declared overflow:** unchanged. `readCappedBytes` and `readCappedBody` reject before reading when declared `Content-Length` exceeds the limit; handlers map to 413. This path already works through the adapter.
- **Streamed overflow:** while reading chunks, the first chunk that pushes total bytes above the limit ends the read. The reader releases its lock without calling `reader.cancel()`; underlying Node streams wrapped by `createReadableStreamFromReadable` are not destroyed. The reader fails with its existing too-large error (`RequestBodyError` reason `too-large` or `PayloadTooLargeError`), so route handlers produce the existing 413 `Payload Too Large` response with `Cache-Control: no-store` and no `Set-Cookie`.
- **Session route mapping:** unchanged from the approved original plan and review-1 spec. `handleSessionRequest` maps `too-large` to 413, unreadable or malformed JSON to 400 `Malformed JSON body`, schema mismatch to 400 `Expected { idToken }`, and calls `IdentityVerifier` only after validation. Valid body at the exact 16 KiB limit still returns 204 with cookie; over-limit body never calls the verifier.
- **Form routes:** `readCappedFormData` and `requireFormData` keep their 413/400 mapping through the same shared `readCappedBytes`; they inherit the non-cancelling overflow behavior.
- **Tracker route:** `readCappedBody` keeps its `PayloadTooLargeError` contract and the tracker route's existing 413 JSON error response; it inherits the non-cancelling overflow behavior.
- **Unconsumed remainder:** after overflow the helper stops reading and does not buffer beyond the limit. The HTTP stack may close or discard the remaining request body after the 413 response; the contract requires the client to observe 413, not connection reset. Same-socket keep-alive reuse after early 413 with an incomplete upload is not guaranteed or required; a separate follow-up request on a fresh connection must succeed. No background drain is added in this amendment.

## Approach and tradeoffs

Chosen approach: replace the overflow `reader.cancel()` call in both shared capped readers with a reader release (for example `reader.releaseLock()` synchronized in the Effect) before failing the existing tagged too-large error. This is a two-file production delta plus tests. It leaves `server.js`, route contracts, and error mapping unchanged and fixes every route using the shared helper and the tracker reader in one policy.

Tradeoffs and risks:

- Removing cancel means the remaining request body is not consumed by the helper. For early 413 responses, Node/Express may close the connection or discard the rest. The accepted requirement is that the client receives 413 instead of `ECONNRESET`; an adapter-shaped test must prove this and that the server remains usable. If the adapter test shows reset, hang, or destroyed response, stop and return to planning for a server-layer/drain option.
- `reader.releaseLock()` is release-only and does not drain; memory stays bounded because no further chunks are stored. Do not introduce background reads that could keep an attacker's stream alive longer than needed.
- Shared helper behavior changes for form routes and tracker route, so targeted helper tests and the full suite must pass; error tags and messages stay identical.
- The adapter test uses the installed React Router Node stream wrapper (or a raw HTTP server exercising the same Node request stream destruction path), not just an in-memory `Request` whose cancel has no socket effect.

## Decisions

Settled with the human:

- On 2026-12-30 Chris approved **expand shared fix**: amend the #621 plan to stop cancelling the underlying request stream on streamed overflow in both `request-body.ts` and tracker-sync's reader, add adapter-shaped 413 tests, and keep dedupe for #625.

Recorded by the agent (routine/reversible):

- Use `reader.releaseLock()` (not cancel) on streamed overflow in both readers; do not change cap values or error types.
- Do not change `server.js` or add middleware; do not add background body draining.
- Add a client-visible 413 adapter test plus helper-level cancel/destroy hook assertions; keep existing declared, exact-limit, malformed, no-body, and CSRF tests.
- Leave the duplicate reader in place for #625; this amendment changes only overflow handling in both copies.

## Rejected alternatives

- **Session-only non-cancelling reader:** leaves form and tracker routes with the same production reset behavior and adds a second overflow policy; rejected when human chose shared fix.
- **Express `server.js` streaming middleware:** requires route-specific limits or a second cap policy in the adapter layer, changes the original non-goal, and duplicates handler enforcement; deferred unless adapter tests show early-response handling fails.
- **Call `reader.cancel()` after writing 413:** the handler cannot write the response before the reader fails/returns; cancel still destroys the adapter request stream through `StreamPump.cancel`; rejected.
- **Drain remaining body before 413:** keeps the connection open longer and requires reading unbounded attacker input after the limit is crossed; rejected for memory/availability and latency.
- **Wait for #625 dedupe before fixing:** #621 would remain unable to satisfy its 413 chunked contract and form/tracker routes would stay affected; rejected.

## Repo facts

- `apps/web/app/lib/request-body.ts:15-33` `readChunks` calls `reader.cancel()` at `:25-28` on streamed overflow; `readCappedBytes` at `:35-52` uses it and backs `readCappedFormData`/`requireFormData` at `:54-80`.
- `apps/web/app/features/tracker-sync/envelope.ts:86-104` duplicates `readChunks` and calls `reader.cancel()` at `:96-99`, failing `PayloadTooLargeError`; `readCappedBody` at `:106-122` is used by `receive-battle-log.ts:119`.
- `apps/web/app/routes/auth.session.ts:12-15` calls `handleSessionRequest`; `session-handler.server.ts:63-75` now uses `readCappedBytes(request, MAX_SESSION_BODY_BYTES)` and maps too-large to 413.
- Installed `@react-router/express@8.3.1` `createRemixRequest` builds the Request with `init.body = createReadableStreamFromReadable(req)` and `duplex = "half"` (`dist/index.js:33-51`); installed `@react-router/node@8.3.1` `StreamPump.cancel` calls `this.stream.destroy(reason)` (`dist/index.js:265-271`).
- Node v26.5.0 raw probe with `createReadableStreamFromReadable`: cancel on chunked overflow yields client `ECONNRESET`; removing cancel or calling `releaseLock` yields client 413 `Payload Too Large`; declared overflow yields 413. A `http.request` `req.end(Buffer(20 KiB))` auto-sets `Content-Length` and therefore tests only the declared path; the adapter test must write chunks incrementally with no `Content-Length` and keep the upload incomplete until overflow. Same-socket keep-alive reuse after a 200 KiB incremental overflow timed out after 413, so follow-up usability is asserted on a fresh connection and same-socket reuse is out of contract.
- Existing tests: `apps/web/app/lib/request-body.test.ts:35-57` covers declared and chunked overflow through an in-memory stream; `apps/web/app/features/tracker-sync/envelope.test.ts:105-140` covers tracker caps; `apps/web/app/lib/auth/identity.server.test.ts` has 27 tests including exact-limit and oversized coverage.
- Audit finding F1 and review rounds 1-2 are the source history; #625 remains the planned duplicate-reader dedupe ticket.

## Planning lenses

- **Lenses:** API (web request body error contract through the Node/Express request adapter and shared capped readers). UI and data lenses are not selected because no component, styling, persistence, or migration changes.
- **Reused pieces:** shared `readCappedBytes`/`readCappedFormData`/`RequestBodyError` (`apps/web/app/lib/request-body.ts`), tracker `readCappedBody`/`PayloadTooLargeError` (`apps/web/app/features/tracker-sync/envelope.ts`), handler 413 mapping (`apps/web/app/lib/auth/session-handler.server.ts`), Node adapter stream wrapper from `@react-router/node`, existing `request-body.test.ts`, `envelope.test.ts`, and `identity.server.test.ts` test patterns.
- **Missing shared pieces:** None. The shared readers already exist; this amendment corrects their overflow behavior rather than adding a helper. Deduplicating the two readers remains #625.

## Slices

### Slice 1: Release capped readers without destroying the adapter request stream and prove client-visible 413

- **Value:** Chunked over-limit requests receive HTTP 413 instead of ECONNRESET on the production Express adapter across session, form, and tracker routes, while memory stays capped and existing error contracts are unchanged.
- **Scope:** `apps/web/app/lib/request-body.ts`, `apps/web/app/features/tracker-sync/envelope.ts`, tests in `apps/web/app/lib/request-body.test.ts`, `apps/web/app/features/tracker-sync/envelope.test.ts`, and new `apps/web/app/lib/auth/session-handler.adapter.test.ts`; existing `identity.server.test.ts` remains passing.
- **Behavior and failure paths:** Declared overflow unchanged 413; streamed overflow releases reader without cancel/destroy and fails too-large error -> existing 413 mapping; exact-limit still succeeds; malformed/no-body 400; schema-invalid 400; verifier not called on over-limit; form/tracker error tags and messages unchanged. The adapter test's HTTP client writes chunks incrementally past 16 KiB without ending the upload, with no `Content-Length`, and asserts before fix `ECONNRESET`/destroyed stream and after fix 413 `Payload Too Large`, `Cache-Control: no-store`, no `Set-Cookie`, zero verifier calls; a follow-up request on a fresh connection succeeds.
- **Acceptance criteria:** No `reader.cancel()` remains in either capped chunk reader; both publish existing too-large errors after releasing the reader; helper tests prove stream cancel/destroy hooks are not invoked; `session-handler.adapter.test.ts` asserts client observes 413 `Payload Too Large` and stream not destroyed before response, and a fresh-connection follow-up request succeeds; keep-alive reuse after early 413 is not asserted; targeted and full checks pass.
- **Verification:** targeted `pnpm --filter web exec vitest run app/lib/request-body.test.ts app/features/tracker-sync/envelope.test.ts app/lib/auth/identity.server.test.ts app/lib/auth/session-handler.adapter.test.ts`, then `pnpm lint`, `pnpm typecheck`, `pnpm test`; fresh review round 3 pass.
- **Docs updates:** None beyond updated plan/spec/review reports.
- **Depends on:** Approved original plan and review-1 spec; accepted review R2-F1.
- **Rollback or stop:** Revert the slice commits; no data, migration, config, deploy, or flag change. Stop and return to planning if removing cancel does not deliver client-visible 413, if connection behavior hangs/destroys response, or if a server-layer change is required.

## Risks and stop points

- **Early response delivery:** Node may handle an unconsumed request body differently under load or keep-alive; `session-handler.adapter.test.ts` must assert client 413 on an incomplete chunked upload plus a working fresh-connection follow-up request. Same-socket keep-alive reuse after early 413 is explicitly out of contract. If client 413 or fresh-connection follow-up fails, stop and route to planning for a server-layer option.
- **Shared helper blast radius:** `readCappedBytes` affects form actions and session; `readCappedBody` affects tracker sync. Run helper, route, and full test suites; do not change error tags/messages.
- **Unconsumed remainder:** helper stops reading after crossing the limit; no background drain. Memory remains bounded; risk is connection handling only.
- **Stop points:** if fix requires changing caps, error contracts, server.js, or adding a new shared abstraction, return to planning/human. If existing tests outside capped readers fail, stop and report baseline/scope conflict.

## Open questions

None.
