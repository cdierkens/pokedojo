---
title: Cap session exchange JSON body with a streamed 16 KiB limit (review 1)
status: superseded
date: 2026-12-30
Supersedes: docs/specs/2026-12-30-session-json-cap.md
---

# Cap session exchange JSON body with a streamed 16 KiB limit (review 1)

## Source

- Ticket: https://github.com/cdierkens/pokedojo/issues/621
- Plan: `docs/plans/2026-12-30-session-json-cap.md` (status: active; approved by Chris 2026-12-30)
- Review finding report: `docs/reports/review-change-621-round-1.report.json`
- Findings addressed: F1 (low/fix), lock the 16 KiB cap constant and add exact-limit acceptance coverage.
- Active prior spec: `docs/specs/2026-12-30-session-json-cap.md` (becomes `superseded` after this revision passes its challenge).
- Glossary and ADRs: None new. Existing ADR-0008 server-verified identity remains applicable and is not changed.

## Change summary

Replace the unbounded `request.json()` read in `handleSessionRequest` with the shared streamed cap `readCappedBytes(request, MAX_SESSION_BODY_BYTES)`, where `MAX_SESSION_BODY_BYTES = 16 * 1024`. Decode the bounded bytes as UTF-8, parse JSON with Effect Schema, then validate with the existing `decodeExchangeBody` before requesting `IdentityVerifier`.

Error mapping: `RequestBodyError` reason `too-large` returns 413 `Payload Too Large`; `unreadable` and malformed JSON return 400 `Malformed JSON body`; schema mismatch returns 400 `Expected { idToken }`. All use the existing `problem` helper so responses keep `Cache-Control: no-store`. DELETE, same-origin, method, content-type, verifier 401/503, and valid 204 cookie behavior remain unchanged. Add route tests for declared and chunked oversized bodies and verify that oversized, malformed, and schema-invalid bodies never call the verifier.

Review-1 revision adds tests only for accepted low finding F1: a constant assertion locking `MAX_SESSION_BODY_BYTES` to `16 * 1024` and exact-limit acceptance coverage (streamed and declared equal 16 KiB) asserting 204, cookie issuance, and one verifier call. No production behavior or source change is expected.

## Code touchpoints

- `apps/web/app/lib/auth/session-handler.server.ts`
  - Add `import { readCappedBytes } from "../request-body";`.
  - Add `export const MAX_SESSION_BODY_BYTES = 16 * 1024;` beside the existing body schema declarations (`ExchangeBody` and `decodeExchangeBody`, currently `:19-20`).
  - Add `const decodeJson = Schema.decodeUnknown(Schema.parseJson());` beside `decodeExchangeBody` (current two-stage parse pattern in `apps/web/app/features/tracker-sync/envelope.ts:32-33,64-72`).
  - Replace the current `request.json()` chain at `:60-67` with:
    ```ts
    const bytes = yield* readCappedBytes(request, MAX_SESSION_BODY_BYTES).pipe(
      Effect.mapError((error) =>
        error.reason === "too-large"
          ? problem(413, "Payload Too Large")
          : problem(400, "Malformed JSON body"),
      ),
    );
    const raw = yield* decodeJson(new TextDecoder().decode(bytes)).pipe(
      Effect.mapError(() => problem(400, "Malformed JSON body")),
    );
    const body = yield* decodeExchangeBody(raw).pipe(
      Effect.mapError(() => problem(400, "Expected { idToken }")),
    );
    ```
  - Keep the `IdentityVerifier` lookup and `createSession` call below this block so no verification runs until body cap, JSON parse, and schema validation pass. Keep the final `.pipe(Effect.merge)` unchanged; every mapped error is a `Response`, matching the existing error channel.
  - Do not change `isSameOrigin`, `isJson`, `problem`, `noContent`, `ExchangeBody`, `decodeExchangeBody`, `apps/web/server.js`, `apps/web/app/features/auth/session-sync.client.ts`, or the routes.

- `apps/web/app/lib/auth/identity.server.test.ts`
  - Extend the import from `./session-handler.server` to include `MAX_SESSION_BODY_BYTES`.
  - Add a verifier spy helper inside `describe("handleSessionRequest")`:
    ```ts
    const runWithVerifierSpy = async <A>(
      effect: Effect.Effect<A, never, IdentityVerifier>,
    ): Promise<{ readonly calls: number; readonly result: A }> => {
      let calls = 0;
      const SpyVerifier = Layer.succeed(IdentityVerifier, {
        createSession: () => {
          calls += 1;
          return Effect.succeed("session:alice");
        },
        verifySession: () => Effect.succeed({ email: null, isAnonymous: false, uid: "spy" }),
      });
      const result = await Effect.runPromise(effect.pipe(Effect.provide(SpyVerifier)));
      return { calls, result };
    };
    ```
  - Keep the existing `post` helper and existing session cookie, invalid token, unavailable verifier, cross-site, origin-only, content-type, DELETE, and method tests unchanged.
  - Adjust the single existing malformed/schema-invalid `it` block to use `runWithVerifierSpy` so it asserts both 400 statuses/messages and zero verifier calls, and add one new no-body regression test using `post(null)` as described in Test cases.
  - Review-1 adds a cap-constant lock test and an exact-limit acceptance test as described in Test cases 6 and 7. Keep the existing `// @vitest-environment node` directive at the top of the file so Node Blob and string Request bodies stream real bytes like other route tests.

## Data and interface shapes

- New export: `MAX_SESSION_BODY_BYTES: number = 16 * 1024` from `apps/web/app/lib/auth/session-handler.server.ts`.
- No request or response schema change: `ExchangeBody = Schema.Struct({ idToken: Schema.NonEmptyString })` and `decodeExchangeBody` stay unchanged.
- Successful POST response remains `204`, empty body, `Cache-Control: no-store`, and `Set-Cookie` carrying the serialized auth cookie.
- Error responses remain plain-text responses from `problem(status, message)` with `Cache-Control: no-store`:
  - 413 `Payload Too Large` for a declared or streamed body over 16 KiB.
  - 400 `Malformed JSON body` for unreadable body bytes or JSON parse failure.
  - 400 `Expected { idToken }` for JSON that parses but does not match `ExchangeBody`.
  - Existing 403, 405, 415, 401, and 503 responses are unchanged.
- `DELETE` still clears the cookie without reading a body. No persistence, migration, or backward-compatibility change.

## Test cases

All assertions are in `apps/web/app/lib/auth/identity.server.test.ts`.

1. **Existing valid exchange still succeeds** (already present, must stay passing): POST `{ idToken: "good-token" }` returns 204, `Set-Cookie` contains `session:alice`, `HttpOnly`, and `Cache-Control` is `no-store`. Proves the new capped path preserves successful cookie issuance.
2. **Declared oversized body returns 413 without verification** (new): POST a valid small JSON body with header `content-length: String(MAX_SESSION_BODY_BYTES + 1)` through `runWithVerifierSpy`. Assert status 413, `await response.text()` is `Payload Too Large`, `Cache-Control` is `no-store`, `Set-Cookie` is null, and `calls` is 0. Fails before implementation because the current handler ignores the header, verifies `"good-token"`, and returns 204.
3. **Chunked oversized body returns 413 without verification** (new): POST `new Blob([JSON.stringify({ idToken: "x".repeat(MAX_SESSION_BODY_BYTES + 1) })])` through `runWithVerifierSpy`; the Blob Request has no declared `Content-Length` (verified in this Node runtime). Assert status 413, `await response.text()` is `Payload Too Large`, `Cache-Control` is `no-store`, `Set-Cookie` is null, and `calls` is 0. Fails before implementation because `request.json()` parses the body and calls the verifier, returning 204 from the spy.
4. **Existing combined malformed/schema-invalid test is a regression guard** (update one existing `it` block, same test count): through `runWithVerifierSpy`, POST `"{not json"` and assert status 400, body text `Malformed JSON body`, and `calls` is 0; POST `{ idToken: "" }` and `{ token: "x" }` and assert status 400, body text `Expected { idToken }`, and `calls` is 0 for each. This is a regression guard, not a fail-first test: the current handler already returns the same 400 messages and skips the verifier. It proves the new capped path keeps those messages and that schema validation still precedes verification; bounded-reader failure is proven by test cases 2 and 3.
5. **No-body POST returns 400 and never verifies** (new regression guard for `RequestBodyError` `unreadable`): send `post(null)` through `runWithVerifierSpy`. Assert status 400, body text `Malformed JSON body`, and `calls` is 0. This covers the unreadable-body mapping; it is a regression guard, not a fail-first test because the current handler already returns 400 for a null body.
6. **Cap constant is locked at 16 KiB** (new review-1 regression guard for F1): assert `expect(MAX_SESSION_BODY_BYTES).toBe(16 * 1024)`. This fails if the exported cap constant drifts from the approved D1 value even while all threshold-derived tests stay green.
7. **Exact-limit body is accepted** (new review-1 regression guard for F1): build `const raw = JSON.stringify({ idToken: "x".repeat(MAX_SESSION_BODY_BYTES - 14) })` and assert `new TextEncoder().encode(raw).byteLength` is `MAX_SESSION_BODY_BYTES`. Send `raw` through `runWithVerifierSpy` twice: once as `post(raw)` with no declared content-length (streamed path) and once as `post(raw, { "content-length": String(MAX_SESSION_BODY_BYTES) })` (declared equal limit). For each, assert status 204, `Set-Cookie` contains `session:alice`, `Cache-Control` is `no-store`, and `calls` is 1. This fails if a comparison changes from strict `>` to `>=` or the limit shrinks, and passes against the current strict boundary.
8. **Existing verifier and request-guard tests stay green** (already present): invalid token 401, unavailable 503, cross-site 403, origin-only 204, non-JSON content type 415, DELETE 204 clearing cookie, and PUT 405. Proves unchanged behavior outside the body-cap path.

Targeted test file expectation: 22 baseline tests plus 2 fail-first oversized tests plus 1 no-body regression test plus 2 review-1 regression guards, 27 passing total. The combined existing malformed/schema-invalid test remains one `it` block.

## Verification commands

Run from the ticket worktree `fix/621-session-json-cap`:

- `pnpm --filter web exec vitest run app/lib/auth/identity.server.test.ts`: expect 27 tests passing, including the two oversized cases, the no-body regression guard, the review-1 cap lock, the exact-limit acceptance test, and updated malformed/schema assertions.
- `pnpm lint`: expect all workspace lint tasks to pass.
- `pnpm typecheck`: expect all workspace typecheck tasks to pass.
- `pnpm test`: expect all workspace tests to pass with no new failures relative to baseline.

No deployment, migration, or E2E command is required for this handler-only change; the manual QA sign-in/sign-out check stays in the ticket for the release stage.

## Docs and generated updates

None. No current-state docs, generated files, glossary terms, ADRs, or release notes change in this spec.

## Rollback and stop points

- Rollback: revert the implementation commit on `fix/621-session-json-cap`; no data, migration, config, flag cleanup, or deployment change is involved. Review-1 rollback reverts the test-only commit added for F1.
- Stop and return to planning if `readCappedBytes` must change behavior or signature, the 16 KiB limit must change, the existing 400 message contract must change, or an existing auth test outside the body-cap path needs a behavior change. Stop if a real dev ID token exceeds 16 KiB. If the exact-limit test exposes an off-by-one production defect, stop and route the comparison change through planning/spec instead of editing behavior in the fix.

## Open gaps

None.
