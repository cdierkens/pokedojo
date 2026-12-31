---
title: Cap and schema-validate the session exchange JSON body
status: superseded
date: 2026-12-30
---

# Cap and schema-validate the session exchange JSON body

## Ticket

- Ticket: https://github.com/cdierkens/pokedojo/issues/621
- Worktree branch: `fix/621-session-json-cap`
- Worktree path: `.worktrees/fix-621-session-json-cap`
- Problem: `/auth/session` calls `request.json()` after same-origin and content-type checks (`apps/web/app/lib/auth/session-handler.server.ts:54-62`). `apps/web/server.js:16-21` rejects only a declared `Content-Length` above 8 MiB, so a chunked JSON POST without that header is buffered with no byte limit before schema validation.
- Intended outcome: Session exchange reads a small streamed body cap through the shared request-body helper, decodes JSON with Effect Schema, and calls the identity verifier only after validation. Oversized declared and chunked bodies return 413 without invoking verification. Valid exchanges and existing malformed JSON, wrong content type, cross-site, method, and verifier errors keep their current behavior.
- Done criteria: Session exchange body is capped at 16 KiB with 413 for declared and streamed oversized bodies; route tests cover valid exchange, declared oversized, chunked oversized, and malformed JSON; oversized and malformed requests never call the verifier; `pnpm lint`, `pnpm typecheck`, and `pnpm test` pass.

## Scope and non-goals

- In scope: `apps/web/app/lib/auth/session-handler.server.ts` and its route tests in `apps/web/app/lib/auth/identity.server.test.ts`.
- Non-goals: changing the Express `server.js` 8 MiB declared-length guard, changing the `session-sync.client.ts` browser client, reading DELETE bodies, deduplicating the tracker-sync capped reader (#625), package boundary work (#624), dependencies, deployment, or feature flags.
- Non-goal: adding a new shared JSON helper while this route is its only caller.

## Behavior and systems model

The `/auth/session` POST request moves through the handler in this order:

1. Method check rejects anything except POST or DELETE with 405.
2. Same-origin check rejects cross-site or missing-provenance requests with 403.
3. DELETE clears the cookie with 204 and never reads a body.
4. Content-type check rejects non-JSON media types with 415.
5. `readCappedBytes` reads the POST body through the shared streamed cap with a 16 KiB limit. A declared `Content-Length` above the limit fails before reading; a streamed body fails when a chunk pushes the total above the limit and cancels the reader.
6. The bounded bytes are decoded as UTF-8 and parsed as JSON through Effect Schema. Malformed JSON returns 400 `Malformed JSON body`.
7. The parsed value is decoded with the existing `ExchangeBody` schema. A missing, empty, or wrong-shape `idToken` returns 400 `Expected { idToken }`.
8. Only after steps 5-7 pass does the handler request `IdentityVerifier` and call `createSession`. Existing 401 invalid token and 503 unavailable responses and the 204 `Set-Cookie` response remain unchanged.

Response mapping:

- `RequestBodyError` reason `too-large` maps to 413 `Payload Too Large` with `Cache-Control: no-store`.
- `RequestBodyError` reason `unreadable` and JSON parse failure map to 400 `Malformed JSON body` with `Cache-Control: no-store`.
- `ExchangeBody` validation failure stays 400 `Expected { idToken }` with `Cache-Control: no-store`.
- No token verification occurs for 413, 400, 403, 405, or 415 responses.

The body buffer is bounded to 16 KiB before JSON parsing or allocation of the full request body. Oversized chunks are rejected without retaining the chunk that crossed the cap.

## Approach and tradeoffs

Reuse `readCappedBytes` from `apps/web/app/lib/request-body.ts` inside `handleSessionRequest`, then decode the bounded bytes with `TextDecoder` and parse JSON through `Schema.decodeUnknown(Schema.parseJson())` before calling the existing `decodeExchangeBody`. This follows the established two-stage decode pattern in `apps/web/app/features/tracker-sync/envelope.ts:32-33,64-72` and preserves the distinct malformed-JSON and schema-invalid 400 messages. The cap constant `MAX_SESSION_BODY_BYTES = 16 * 1024` lives with the session handler.

The main tradeoff is reusing the existing byte reader and doing JSON parsing in the handler instead of introducing a generic JSON reader. The session payload is tiny, the helper already enforces both declared and streamed limits, and no second JSON route needs the abstraction today.

## Decisions

- **D1: 16 KiB cap.** Settled with the human on 2026-12-30 in planning round 1. 16 KiB is ample for a Firebase ID token exchange and matches the audit example, while bounding memory before parsing.
- **D2: Reuse `readCappedBytes` instead of adding `readCappedJson`.** Agent routine reversible choice. Keeps the change inside the session handler, reuses the proven streamed cap, and avoids a shared abstraction with one caller.
- **D3: Preserve existing 400 messages with two-stage Effect Schema decoding.** Agent routine choice. `Schema.decodeUnknown(Schema.parseJson())` separates malformed JSON from schema shape errors, matching the current 400 responses; schema validation moves before `IdentityVerifier`.
- **D4: Return 413 `Payload Too Large` with `Cache-Control: no-store`.** Agent routine choice consistent with the existing `problem` helper and the form-route 413 convention (`apps/web/app/lib/request-body.ts:68-80`).
- **D5: Keep `apps/web/server.js` unchanged.** Agent routine scope choice. Its declared-length guard stays as defense in depth; the session handler cap closes the chunked path.

## Rejected alternatives

- **Add a generic `readCappedJson` helper now:** only one route needs it; a generic helper would have to encode JSON error policy or return raw unknown with a new error reason. Defer until a second JSON route exists.
- **Keep `request.json()` and rely on `server.js`:** the Express guard only inspects declared `Content-Length`, so chunked requests still reach unbounded JSON parsing without adding a proxy-level cap outside this repo.
- **Use `Schema.parseJson(ExchangeBody)` in one step:** collapses malformed JSON and `{ idToken }` schema mismatch into one error path, losing the existing distinct 400 messages.
- **Raise or remove the session route cap:** leaves the memory-exhaustion path the audit finding F1 identifies.

## Repo facts

- `apps/web/app/lib/auth/session-handler.server.ts:19-20` defines `ExchangeBody` and `decodeExchangeBody`.
- `apps/web/app/lib/auth/session-handler.server.ts:22-29` defines the `problem` and `noContent` response helpers; `:36-58` implements same-origin, method, DELETE, and JSON content-type checks.
- `apps/web/app/lib/auth/session-handler.server.ts:60-67` currently reads `request.json()` and maps malformed JSON and schema failure to 400.
- `apps/web/app/lib/request-body.ts:8-11` defines `RequestBodyError` with `too-large` and `unreadable` reasons.
- `apps/web/app/lib/request-body.ts:35-52` implements `readCappedBytes` with declared header and streamed chunk enforcement; `apps/web/app/lib/request-body.test.ts:35-57` tests both paths.
- `apps/web/app/features/tracker-sync/envelope.ts:32-33,64-72` shows the existing two-stage `Schema.decodeUnknown(Schema.parseJson())` then schema decode pattern.
- `apps/web/app/features/deck-audit/deck-audit-route.test.ts:77-95` shows the route-test pattern for an oversized chunked Request using a Blob body.
- `apps/web/app/lib/auth/identity.server.test.ts:137-230` holds the existing `handleSessionRequest` tests: 22 tests in this file pass at branch base `2952e34`.
- Audit finding F1, candidate 1, and its passing challenge round 3 at confidence 90 are the ticket source; audited-content SHA-256 `64ad435a61c63f11d7e9950976151ff689cb9bdf7dd1d62c78d186ccac467312` recomputes from the audit's required sections.

## Planning lenses

- **Lenses:** API (route handler `/auth/session` request body parsing, schema validation, and HTTP error contract). UI and data lenses are not selected because no component, styling, or persistence model changes.
- **Reused pieces:** `readCappedBytes` and `RequestBodyError` (`apps/web/app/lib/request-body.ts:8-52`) for the streamed cap; the two-stage JSON parse pattern (`apps/web/app/features/tracker-sync/envelope.ts:32-33,64-72`); `ExchangeBody` and `decodeExchangeBody` (`apps/web/app/lib/auth/session-handler.server.ts:19-20`); `problem`, `isSameOrigin`, `isJson`, and `noContent` (`apps/web/app/lib/auth/session-handler.server.ts:22-58`); the session test harness (`apps/web/app/lib/auth/identity.server.test.ts:137-230`); and the chunked Request pattern (`apps/web/app/features/deck-audit/deck-audit-route.test.ts:77-95`).
- **Missing shared pieces:** None. No new shared JSON reader is added in this slice; the existing byte cap is extended to the session route and the missing abstraction is recorded as rejected until a second caller exists.

## Slices

### Slice 1: Bound and schema-validate session exchange bodies before verification

- **Value:** Chunked and declared oversized POSTs to `/auth/session` return 413 without buffering unbounded JSON or invoking the identity verifier, while valid sign-in and existing error responses remain unchanged.
- **Scope:** `apps/web/app/lib/auth/session-handler.server.ts` and `apps/web/app/lib/auth/identity.server.test.ts`.
- **Behavior and failure paths:** Follow the ordered handler flow above. Declared `Content-Length` above 16 KiB and a chunked body exceeding 16 KiB return 413 with no verifier call. Unreadable bodies and malformed JSON return 400 `Malformed JSON body`. Schema-invalid JSON returns 400 `Expected { idToken }`. Existing 403, 405, 415, 204, 401, and 503 behavior remains unchanged.
- **Acceptance criteria:** Valid exchange still returns 204 and the session cookie; declared oversized returns 413 and never calls the verifier; chunked oversized returns 413 and never calls the verifier; malformed JSON returns 400 and never calls the verifier; existing same-origin, content-type, method, DELETE, and verifier error tests still pass; no new dependencies; `pnpm lint`, `pnpm typecheck`, and `pnpm test` pass.
- **Verification:** `pnpm --filter web exec vitest run app/lib/auth/identity.server.test.ts` (baseline 22 tests pass), then `pnpm lint`, `pnpm typecheck`, and `pnpm test`. Tests use a verifier spy to prove zero calls on oversized and malformed requests.
- **Docs updates:** None. No glossary term or ADR is required for this reversible handler limit.
- **Depends on:** None.
- **Rollback or stop:** Revert the slice commit; no data migration, config, or flag cleanup. Stop if an existing session test changes behavior unrelated to body caps or if a real dev token exceeds the 16 KiB cap.

## Risks and stop points

- **Valid token size:** a future ID token larger than 16 KiB would be rejected; typical Firebase ID tokens are a few KB. Bounded by adjusting the constant in a small follow-up; stop if dev sign-in shows a token above the cap.
- **Error contract drift:** combining JSON parsing and schema validation would change current 400 messages; the two-stage decode and tests prevent that.
- **Chunked test realism:** the route test must send a Request without a declared `Content-Length`; the existing Blob-body route-test pattern proves the streamed branch.
- **Baseline drift:** targeted session tests pass 22 tests at base `2952e34`; re-check the baseline before editing if `origin/main` moves.
- **Stop points:** stop for a human decision if the cap must change, if existing auth behavior has to change, or if a full-suite failure cannot be distinguished from baseline.

## Open questions

None.
