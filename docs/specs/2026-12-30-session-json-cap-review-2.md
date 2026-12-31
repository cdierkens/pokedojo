---
title: Cap session exchange JSON body with a streamed 16 KiB limit (review 2)
status: superseded
date: 2026-12-30
Supersedes: docs/specs/2026-12-30-session-json-cap-review-1.md
---

# Cap session exchange JSON body with a streamed 16 KiB limit (review 2)

## Source

- Ticket: https://github.com/cdierkens/pokedojo/issues/621
- Plan: `docs/plans/2026-12-30-session-json-cap-review-1.md` (status active; approved by Chris 2026-12-30)
- Review finding report: `docs/reports/review-change-621-round-2.report.json`
- Findings addressed: R2-F1 (medium/fix, routed write-plan and human): Express adapter turns streamed-overflow `reader.cancel()` into request socket destruction before 413.
- Human decision: Chris approved expand shared fix on 2026-12-30, authorizing `releaseLock` overflow handling in both capped readers plus adapter and helper regression tests.
- Active prior spec: `docs/specs/2026-12-30-session-json-cap-review-1.md` (becomes `superseded` after this revision passes its challenge).
- Glossary and ADRs: None new. Existing ADR-0008 server-verified identity remains applicable and unchanged.

## Change summary

Preserve the approved session exchange behavior from review-1: `handleSessionRequest` uses `readCappedBytes(request, MAX_SESSION_BODY_BYTES)` with 16 KiB, maps too-large to 413 `Payload Too Large`, unreadable/malformed JSON to 400 `Malformed JSON body`, schema mismatch to 400 `Expected { idToken }`, preserves exact-limit 204 cookie behavior, CSRF/content-type/method/DELETE behavior, and calls `IdentityVerifier` only after validation.

Review-2 delta: stop cancelling adapter-backed request streams on streamed overflow. In both `apps/web/app/lib/request-body.ts` and `apps/web/app/features/tracker-sync/envelope.ts`, replace the overflow `reader.cancel()` effect with a synchronized `reader.releaseLock()` before failing the existing too-large error. Add helper tests proving the stream cancel hook is not called and the lock is released, plus a Node HTTP adapter test using the installed React Router stream wrapper to prove an incomplete chunked upload over 16 KiB receives HTTP 413 and a fresh follow-up request succeeds. No `server.js`, cap value, error text/type, cookie, schema, route, or production handler change is expected.

## Code touchpoints

- `apps/web/app/lib/request-body.ts`
  - In `readChunks`, current overflow branch at `:25-28` calls `reader.cancel()` inside `Effect.ignore(Effect.tryPromise(...))` then fails `RequestBodyError` `too-large`.
  - Replace the cancel effect with a synchronous release and the same failure:
    ```ts
    if (next > limit) {
      return Effect.sync(() => {
        reader.releaseLock();
      }).pipe(
        Effect.zipRight(Effect.fail(new RequestBodyError({ message: "Request body is too large", reason: "too-large" }))),
      );
    }
    ```
  - Do not change chunk accumulation, limit comparisons, `readCappedBytes`, `readCappedFormData`, `requireFormData`, exported caps, or error types.

- `apps/web/app/features/tracker-sync/envelope.ts`
  - In duplicate `readChunks`, current overflow branch at `:96-99` calls `reader.cancel()` then fails `PayloadTooLargeError`.
  - Replace with the same release pattern and existing failure:
    ```ts
    if (next > limit) {
      return Effect.sync(() => {
        reader.releaseLock();
      }).pipe(
        Effect.zipRight(Effect.fail(new PayloadTooLargeError({ limit }))),
      );
    }
    ```
  - Do not change envelope parsing, `readCappedBody`, max body values, error tags, or route response mapping. Reader dedupe stays with #625.

- `apps/web/app/lib/request-body.test.ts`
  - Add `readCappedBytes` to the import from `./request-body` if not already imported.
  - Add one test proving streamed overflow releases without cancelling: create a `ReadableStream<Uint8Array<ArrayBuffer>>` with a `cancel()` callback that sets `cancelled = true` and a `start(controller)` that enqueues a chunk larger than the limit without closing the stream; run `Effect.either(readCappedBytes({ body, headers: new Headers() }, limit))`; assert `Left` with reason `too-large`, `cancelled` is false, and `body.locked` is false.

- `apps/web/app/features/tracker-sync/envelope.test.ts`
  - Add one test with the same custom-stream shape for `readCappedBody`: cancel callback sets `cancelled = true`, stream enqueues a chunk over the limit without closing, run `Effect.either(readCappedBody({ body, headers: new Headers() }, limit))`; assert `Left` with `PayloadTooLargeError`, `cancelled` is false, and `body.locked` is false.

- Create `apps/web/app/lib/auth/session-handler.adapter.test.ts`
  - Start with `// @vitest-environment node`.
  - Use `createServer` and `request as httpRequest` from `node:http`, `createReadableStreamFromReadable` from `@react-router/node`, Effect/Layer, `handleSessionRequest` and `MAX_SESSION_BODY_BYTES` from `./session-handler.server`, and `IdentityVerifier` from `./identity.server`.
  - Server handler builds Request headers from `req.headers` with an `Object.entries` loop (`value === undefined` skipped; arrays appended item by item to a new `Headers`; strings appended directly), wraps the incoming Node request with `createReadableStreamFromReadable(req)`, and constructs the Request with a type-safe init variable:
    ```ts
    type DuplexRequestInit = RequestInit & { readonly duplex: "half" };
    const init: DuplexRequestInit = {
      body: createReadableStreamFromReadable(req),
      duplex: "half",
      headers,
      method: req.method ?? "POST",
    };
    const request = new Request(`http://${req.headers.host ?? "127.0.0.1"}${req.url ?? "/auth/session"}`, init);
    ```
    where the URL host matches the request `Host` (including port) and same-origin headers (no inline `duplex` literal in a DOM `RequestInit`, no `new Headers(req.headers)`, no type assertion). Run `handleSessionRequest` with a spy `IdentityVerifier` whose `createSession` increments `calls` and returns `Effect.succeed("session:alice")`, and write the Response status, headers, and body back to `res`.
  - Test name: `"returns 413 for an incomplete chunked upload and serves a fresh follow-up request"`. Use a fresh connection (`agent: false`) and explicit `method: "POST"` on both client requests. Test-level/extend-scope variables track the active `ClientRequest` and HTTP `Server`.
  - Cleanup uses `afterEach(async () => { activeRequest?.destroy(); activeRequest = undefined; if (server?.listening) { const closed = once(server, "close"); server.close(); await closed; } server = undefined; })` with `once` from `node:events` (and any timeout timer cleared); do not use `try/finally` because repo lint bans `TryStatement`. This guarantees request/server cleanup on assertion failure and success paths.
  - First client request calls `httpRequest({ agent: false, headers, hostname: "127.0.0.1", method: "POST", path: "/auth/session", port }, ...)` with headers `Content-Type: application/json`, `Origin: http://127.0.0.1:<port>`, `Sec-Fetch-Site: same-origin`, no `Content-Length`; it calls `write` with a JSON prefix and a chunk `x.repeat(MAX_SESSION_BODY_BYTES)` (or equivalent total past 16 KiB) and keeps the request open without `end()` while waiting for response or error. Wait via a bounded timeout and resolve through an Effect-based helper (for example `Effect.async` plus `Effect.timeout`, run with `Effect.runPromise`, with no `new Promise` or `Promise.race`); on timeout destroy the request and record timeout as an error.
  - Assert first request receives no error, status 413, body text `Payload Too Large`, `Cache-Control: no-store`, no `Set-Cookie`, and `calls` is 0. Before the fix this fails because `reader.cancel()` destroys the adapter stream and the client sees `ECONNRESET` or timeout instead of 413.
  - Second follow-up request uses a new connection (`agent: false`), explicit `method: "POST"`, and a complete valid body `JSON.stringify({ idToken: "good-token" })` with the same headers; assert status 204, `Set-Cookie` contains `session:alice`, and `calls` is 1. Cleanup closes the HTTP server via `afterEach` on both pass and failure.

- `apps/web/app/lib/auth/identity.server.test.ts`
  - Keep all 27 existing tests unchanged. No production handler changes are required in this revision.

## Data and interface shapes

- No new exports, types, caps, schemas, or response changes.
- `RequestBodyError` keeps `reason: "too-large"` and message `"Request body is too large"`; `PayloadTooLargeError` keeps `limit`.
- Streamed overflow now calls `reader.releaseLock()` synchronously before failing the same error; no `reader.cancel()` call remains in either capped reader.
- HTTP contracts unchanged: session 413 `Payload Too Large` with `Cache-Control: no-store` and no `Set-Cookie`; exact 16 KiB valid session body returns 204 with cookie; malformed/schema-invalid return existing 400 messages; form/tracker mappings unchanged.
- Same-socket keep-alive reuse after an incomplete early-413 upload is not guaranteed or asserted; the follow-up request uses a fresh connection.
- No persistence, migration, dependency, flag, or config change.

## Test cases

1. **Existing capped-reader and session tests stay green**: `identity.server.test.ts` 27 tests (including exact-limit and declared/chunked overflow), existing `request-body.test.ts` 5 cap tests, existing `envelope.test.ts` 22 executed tests (17 `it` declarations including one `it.each` with 6 cases). Proves no contract regression.
2. **`request-body.test.ts` streamed overflow does not cancel or stay locked** (new): custom `ReadableStream` with `cancel()` spy and one over-limit chunk; assert `readCappedBytes` Left too-large, cancel spy false, `body.locked` false. Fails before fix because current `reader.cancel()` invokes the cancel callback.
3. **`envelope.test.ts` streamed overflow does not cancel or stay locked** (new): same custom stream for `readCappedBody`; assert Left `PayloadTooLargeError`, cancel spy false, `body.locked` false. Fails before fix via `reader.cancel()`.
4. **`session-handler.adapter.test.ts` incomplete chunked upload gets 413 and fresh follow-up works** (new): server constructed with installed `createReadableStreamFromReadable`, type-safe `DuplexRequestInit`, and `afterEach` cleanup; both client requests use `agent: false` and `method: "POST"`; first incomplete chunked request writes chunks past 16 KiB with no `Content-Length` and no `end()` while waiting; assert 413, body `Payload Too Large`, `Cache-Control: no-store`, no `Set-Cookie`, verifier calls 0; second fresh-connection complete valid request asserts 204, cookie `session:alice`, calls 1. Fails before fix with ECONNRESET/timeout; passes after `releaseLock`.

Targeted test counts: `request-body.test.ts` 6, `envelope.test.ts` 23, `identity.server.test.ts` 27, `session-handler.adapter.test.ts` 1; 57 tests passing total.

## Verification commands

Run from the ticket worktree `fix/621-session-json-cap`:

- `pnpm --filter web exec vitest run app/lib/request-body.test.ts app/features/tracker-sync/envelope.test.ts app/lib/auth/identity.server.test.ts app/lib/auth/session-handler.adapter.test.ts`: expect 57 tests passing.
- `pnpm lint`: expect all workspace lint tasks to pass.
- `pnpm typecheck`: expect all workspace typecheck tasks to pass.
- `pnpm test`: expect all workspace tests to pass with no new failures relative to baseline.

No deploy, migration, or E2E command is required; ticket Manual QA sign-in/sign-out remains release-stage.

## Docs and generated updates

None. No current-state docs, generated files, glossary terms, ADRs, or release notes change.

## Rollback and stop points

- Rollback: revert the review-2 reader/test commits on `fix/621-session-json-cap`; no data, migration, config, flag, or deployment change.
- Stop and return to planning if `reader.releaseLock()` causes locked-stream or runtime errors, the adapter test cannot produce client-visible 413 or a working fresh-connection follow-up, existing capped-reader errors or tests change unexpectedly, or a `server.js`/server-layer change becomes necessary. Same-socket keep-alive reuse after early 413 is out of contract and must not be silently added.

## Open gaps

None.
