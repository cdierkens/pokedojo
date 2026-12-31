---
title: Rate-limit paid Card Search queries across Cloud Run instances
status: superseded
date: 2026-12-31
---

# Rate-limit paid Card Search queries across Cloud Run instances

## Ticket

- Ticket: https://github.com/cdierkens/pokedojo/issues/630
- Worktree branch: `fix/630-card-search-rate-limit`
- Worktree path: `.worktrees/fix-630-card-search-rate-limit`
- Problem: `/toolbelt/card-search` is public and default-on. Its loader calls `CardFunctionSearch`, which on a query-cache miss calls Gemini query parsing and Vertex embedding with no auth, quota, `429`, or `Retry-After`. The only limit is a per-process 1000-entry FIFO cache. Concurrent Cloud Run instances and distinct queries can produce unbounded paid calls when the site is shared or crawled.
- Intended outcome: paid Card Search work is bounded before Gemini or Vertex runs, by a quota shared across Cloud Run instances; over-limit interactive requests return `429` with `Retry-After`; anonymous guests keep their first query and normal interactive use; facet-only, cached, and materialized queries without a paid embed stay cheap; logs identify limited requests without storing raw query text.
- Done criteria: a shared quota check runs before every Gemini or Vertex cache-miss call; over-limit interactive searches return `429` with `Retry-After` and no paid call, on both document and single-fetch responses; pre-cookie requests are bounded by a looser IP bucket using the trusted proxy-appended client IP; tests cover first query, limit, window reset, cookie-less/pre-cookie, spoofed forwarding headers, materialized/cached, facet-only, and `count=1` behavior; the chosen limits and operator behavior are documented for follow-up tuning; `pnpm lint`, `pnpm typecheck`, `pnpm test`, and the Firestore emulator integration suite pass.

## Scope and non-goals

In scope:

- Pure quota policy and service contract in `packages/logic` for Card Search paid-call quotas: 60 consumed paid searches per UTC hour per verified anonymous uid, 600 per UTC hour per client IP, 429 retry value to the end of the UTC hour window, and subject key derivation helpers.
- Firestore-backed shared quota store in `packages/db` using transactional window documents keyed by hashed uid and hashed IP, with an `expireAt` TTL field and a Pulumi Firestore TTL field resource for collection `cardSearchQuota`.
- `CardFunctionSearch` request context and cache-miss charging so quota is consumed only when a paid parser or embedding call is about to run, at most once per search request; quota failures propagate as distinct failures instead of being swallowed by provider-error fallbacks or wrapped as generic search errors.
- Card Search loader wiring: verified uid from the session cookie when present, trusted client IP from the final `X-Forwarded-For` entry when it is a valid IP, `429` response with `Retry-After`, `Cache-Control: no-store`, and friendly status text, count-only degradation, structured limited log without query text, and `503` fail-closed when the quota store is unavailable.
- Route `headers` export so document responses and single-fetch data responses retain `Retry-After` and `Cache-Control` on 429.
- Remove raw free-text query content from existing Card Search debug logs and ensure new quota/limit logs contain no raw query text, uid, or IP.
- Unit, route, router-level, and Firestore emulator tests for the contract.

Non-goals:

- Edge or load-balancer enforcement (Cloud Armor, HTTPS load balancer, or Cloud Run rate limiting). Firestore transactions enforce the shared quota across instances without new edge infrastructure.
- Changing Gemini or Vertex models, parser prompts, embeddings, retrieval ranking, query caches, or the `/api/card-search` builder route.
- Limiting materialized facet-only rows or cached query results. Materialized free-text queries that miss the embed cache pay one unit because they still call Vertex.
- Limiting anonymous sign-in itself.
- Sharing the limiter implementation with tracker throttle from #496 or deduplicating capped readers (#625).

## Behavior and systems model

Actors: anonymous or signed-in browser visitor, Card Search loader, `CardFunctionSearch` service, Firestore quota store, Gemini parser, Vertex embeddings.

Request flow:

1. The Card Search loader runs the `card-search` flag check and parses query params as today.
2. Blank searches and facet-only searches with no paid embed continue without paid work. The search service still receives a request context with the verified uid, trusted client IP, and current time.
3. The loader reads the verified uid from the `pokedojo-auth` session cookie through the existing identity helper. Absent, expired, or invalid cookies yield no uid. A verifier outage logs a warning and yields no uid, matching existing behavior.
4. The loader derives the client IP from only the final entry in `X-Forwarded-For`, which Cloud Run appends after any caller-supplied entries. Caller-controlled leading entries are ignored. The loader validates only that final token as an IP; if the header is missing or the final token is invalid, the loader uses a stable `unknown` fallback key so quota still applies rather than scanning left into spoofable values or skipping quota.
5. The loader passes `{ ip, now, uid }` to `CardFunctionSearch.search` as request context. The Live layer includes a Firestore-backed `CardSearchQuotaStore`.
6. Inside `CardFunctionSearch`, the first paid operation in a search request checks and consumes one quota unit before calling `parser.parse` or `vertex.embedText` on a cache miss. Subsequent paid cache misses in the same search request do not consume again. Cache hits, facet-only searches, materialized searches with no free-text vector, and `count=1` requests that stay on cache hits consume nothing. A materialized free-text query that misses the embed cache consumes one unit before Vertex, even though it skips Gemini.
7. Quota consumption uses one Firestore transaction. With a uid, it checks and increments both the uid and IP hourly windows; the request is allowed only when both are below their limits. Without a uid, it checks and increments only the IP hourly window. Each bucket document stores `{ count, expireAt, windowKey }` where `windowKey` is the UTC hour `yyyymmddhh` and `expireAt` is 24 hours after the write. A new hour resets the count to 1 in the same document. The collection has a Firestore TTL policy on `expireAt` so inactive subject documents are removed after expiry.
8. On limit: fail with `CardSearchQuotaExceededError` carrying `bucket` (`"uid"` or `"ip"`) and `retryAfterSeconds` to the end of the UTC hour. No Gemini or Vertex call runs. The route catches that error, logs the structured limited warning with `bucket` and `retryAfterSeconds`, and throws a `Response` with status `429`, friendly `statusText`, `Retry-After`, and `Cache-Control: no-store`. The route exports `headers` starting from `new Headers(parentHeaders)` so root security headers are preserved on rendered document responses, then adds `Retry-After` and `Cache-Control` from `errorHeaders` (or `loaderHeaders`) so 429 document and `.data` responses include them. React Router returns loader redirects before route `headers` runs; redirects keep existing behavior and are not claimed to gain route headers. The route error boundary shows the friendly 429 message. For `count=1`, the loader catches the limit like existing background count failures and returns the empty count sentinel instead of an error page.
9. On quota store failure: fail closed with `CardSearchQuotaStoreError` before paid work; interactive searches return `503` (existing error boundary Service unavailable path) and `count=1` degrades to the empty count sentinel.
10. Quota window state is scoped per hashed uid and per hashed IP across all Cloud Run instances. Raw uid, raw IP, and query text are not written to quota documents or logs. Limited requests emit a structured warning from the route with only the limiting bucket kind (`uid` or `ip`) and `retryAfterSeconds` carried by `CardSearchQuotaExceededError`. Existing Card Search debug logs that include `freeText` are redacted to remove query text.

Failure and recovery paths:

- Quota transaction contention retries inside Firestore; repeated failure surfaces as `CardSearchQuotaStoreError` and no paid call.
- Parser or embedding provider failure still degrades as today, but only the provider call is in the forgiving region; quota limit and quota store failures escape it. `CardFunctionSearch`'s final catch-all wrapping must exclude `CardSearchQuotaExceededError`, `CardSearchQuotaStoreError`, and `RulesetNotPopulatedError`.
- A paid call failure does not refund the consumed unit; the cache continues to store only successes.
- A request with both uid and IP buckets limited reports `CardSearchQuotaExceededError` with `bucket: "uid"` first; both share the same UTC hour retry value. Tests cover uid-limited, IP-limited, and both-limited precedence.
- Next UTC hour resets both buckets on their next transaction without cleanup jobs; TTL removes expired subject documents.

## Approach and tradeoffs

Chosen approach: Firestore transactional hourly quota documents keyed by hashed verified uid with a higher per-IP ceiling, charged by `CardFunctionSearch` immediately before cache-miss paid calls, with quota failures propagating separately from provider fallbacks.

Why it fits:

- The app already uses Firestore admin transactions for shared tracker rate windows, so this adds no service or infrastructure beyond a Firestore TTL field policy.
- Charging at the cache-miss boundary matches real paid work and leaves cached, facet-only, and materialized-without-embed queries cheap.
- Two buckets let a uid be bounded tightly while an IP ceiling gives pre-cookie and shared-network grace instead of a strict shared-IP limit. Anonymous Firebase uids are user-mintable, so the IP ceiling is also the practical bound on uid rotation. Using the rightmost proxy-appended IP prevents trivial caller spoofing.
- One quota unit per search request, even when both parser and embed miss, matches the operator limit "paid searches per hour" and avoids charging a single user action twice.
- Making quota failures distinct avoids silently returning degraded 200 results or continuing to the next paid call after a limit.

Tradeoffs and risks:

- Firestore reads/writes add a small latency only on paid cache misses, not on cache hits. This is acceptable because the paid Vertex call dominates latency.
- Hourly fixed windows allow bursts across a boundary; this is simple, shared with tracker rate limiting, and tunable later.
- Uid rotation through fresh anonymous accounts can bypass the uid bucket; the IP bucket bounds it. A distributed attacker with many IPs is outside app-level quota and remains a follow-up for edge controls if telemetry shows abuse.
- Fail-closed on Firestore outage blocks new paid searches but avoids uncapped spend; cached searches still work.
- TTL cleanup is eventually consistent; Firestore does not delete immediately at expiry. A single document per subject remains bounded by TTL rather than growing forever.
- Client IP trust depends on Cloud Run appending the real peer to `X-Forwarded-For`; a staging/dev header readback is required before release, and the unit tests must prove spoofed leading values map to one bucket.

## Decisions

Settled with the human on 2026-12-31:

- **Firestore transactional windows instead of edge infrastructure.** No new load balancer, Cloud Run rule, or Cloud Armor; shared across Cloud Run instances.
- **Limits: 60 paid searches per hour per verified anonymous uid, 600 per hour per IP.** Tunable after rollout.
- **Charge only on cache-miss paid calls, at most once per search request.** Facet-only searches, cache hits, and materialized searches with no free-text embed stay free. A materialized free-text query that misses the embed cache or a `count=1` request that triggers a paid embedding consumes one unit; when limited, `count=1` returns the empty count sentinel instead of an error page.

Recorded by the agent (routine and reversible):

- **UTC hourly window document per bucket** storing `{ count, expireAt, windowKey }`; retry to the end of the current UTC hour using the existing window-key and retry helpers from logic.
- **Dual uid and IP buckets when uid exists.** Both must allow; no uid uses the IP bucket only. Validate only the final `X-Forwarded-For` token; an `unknown` fallback key applies when no valid final IP is present, never scanning left into caller-controlled entries.
- **Fail closed with 503 on quota store failure.** Never call Gemini or Vertex on a quota store error.
- **Quota errors are not provider errors.** Restructure cache-miss helpers so only parser and embedding provider failures are caught; quota limit and store errors propagate through `CardFunctionSearch` and bypass its catch-all wrapper.
- **Quota limit error carries bucket kind.** Define Card Search-specific `CardSearchQuotaExceededError` with `{ bucket: "uid" | "ip", retryAfterSeconds }` instead of reusing tracker `RateLimitedError`, so route logging and 429 mapping use a typed contract. Both-limited precedence is `uid`.
- **429 uses a thrown Response with route `headers` export.** Set friendly status text, `Retry-After`, and `Cache-Control: no-store`; route `headers` starts from `new Headers(parentHeaders)` and adds those two headers from `errorHeaders` or `loaderHeaders` so root security headers are not dropped on rendered responses. Test document and `.data` 429 responses and root security headers on allowed 200 and 429 rendered document responses; loader redirects are not claimed to carry route headers because React Router returns them before `headers` runs.
- **TTL cleanup:** write `expireAt` 24 hours ahead and add a Pulumi `gcp.firestore.Field` TTL policy for `cardSearchQuota.expireAt`.
- **Redact existing query text from debug logs** and log only bucket kind and retry seconds on limit. No uid, IP, or query text.

## Rejected alternatives

- **In-process counter:** lost on restart and not shared across Cloud Run instances; does not satisfy the ticket.
- **UID-only quota:** anonymous accounts are easy to mint; a higher IP ceiling is needed as a practical bound and pre-cookie grace.
- **Strict shared-IP limit only:** risks blocking schools, tournaments, and other shared networks; looser IP ceiling plus uid bucket avoids that.
- **Charge every non-empty Card Search request in the loader:** would charge cache hits and materialized queries and cannot see parser/embed cache misses.
- **Use first `X-Forwarded-For` entry:** caller-controlled behind Cloud Run; spoofing a new leading value per request defeats the IP bucket.
- **Swallow quota errors with `Effect.either` or catch-all wrapping:** would continue to paid calls or return degraded `200` results instead of `429`/`503`.
- **Throw 429 without route `headers` export:** document responses would drop `Retry-After` and `Cache-Control`; direct loader tests would pass while real responses fail.
- **Separate Cloud Armor / HTTPS load balancer:** added infrastructure and cost for a single route; defer until telemetry justifies edge controls.
- **Charge inside parser and embed services independently:** risks double-charging one search request when both miss and requires request context inside lower-level layers.
- **Fail open on quota store outage:** would leave paid calls unbounded during Firestore outage.
- **No TTL cleanup:** quota documents would accumulate for every distinct uid and IP ever seen.

## Repo facts

- `apps/web/app/routes/toolbelt.card-search.tsx:28-74` loads Card Search, checks the flag, parses query params, calls `CardFunctionSearch.search` with `facetsMaterialized` and `limit: countOnly ? 0 : 25`, catches existing errors for count-only requests, and runs through `runLoader` with `CardFunctionSearchLive`. The route has no `headers` export at base `c1ed8f6`.
- `apps/web/app/routes/toolbelt.card-search.tsx:21-23` exports `RouteErrorBoundary`; `apps/web/app/components/route-error-boundary.tsx` maps status numbers to title/message and uses `statusText` for unknown statuses.
- `apps/web/app/lib/run-effect.ts:17-65` maps tagged errors to thrown `Response(tag, { status })` with no custom headers or status text; quota limit headers need their own response path.
- `packages/db/src/queries/card-function-search.ts:5-9` is the `CardFunctionSearch` service interface; it currently takes only `CardFunctionQuery` and fails with `CardFunctionSearchError | RulesetNotPopulatedError`.
- `packages/db/src/queries/card-function-search-live.ts:63-71` lists `CardFunctionSearchDeps`; `:151-184` defines per-service FIFO parse and embed caches; `:168-184` shows cache hits skip parser/embed; `:198-202` calls parser only for non-materialized text with `Effect.either` swallowing provider failure; `:219-221` logs `freeText` in debug output; `:230-237` calls `cachedEmbed` for non-empty free text with `Effect.either` swallowing failures; `:370-379` catch-all wraps every non-ruleset error into `CardFunctionSearchError`; `:406-444` holds the cached search singleton and Live layer wiring with every dependency provided.
- `packages/db/src/queries/card-function-search-live.test.ts` has 34 passing tests at base `c1ed8f6`; `packages/db/src/queries/card-function-search.integration.test.ts` has 5 passing tests at base and calls `makeCardFunctionSearch(...).search(query)` at lines 367, 382, 395, 409, and 418. Both run under default `pnpm --filter @pokedojo/db test`; `apps/web/app/features/card-search/card-search-route.test.ts` has 10 passing tests at base and asserts exact query arguments at lines 151, 187, 274, and 303.
- `packages/logic/src/tracker-sync/tracker-token-store.ts:13-54` defines the existing hourly rate constants, UTC `rateWindowKey`, `secondsUntilWindowEnd`, `RateLimitedError`, and store service pattern; `:50-54` defines `RateLimitedError` with `retryAfterSeconds`.
- `packages/db/src/tracker-sync/tracker-token-store-firestore.ts:60-93` uses `db.runTransaction` and window counts for tracker rate limiting; `tracker-token-store-firestore.emulator.test.ts:70-99` tests window limit and reset in the emulator.
- `apps/web/app/lib/auth/identity.server.ts:149-199` provides `getVerifiedIdentity`, `getVerifiedUidEffect`, and `getVerifiedUid`; invalid or absent cookies yield none, verifier outage is logged and treated as none.
- React Router 8.3.1 route `headers` function receives `{ actionHeaders, errorHeaders, loaderHeaders, parentHeaders }`; without a `headers` export only cookies from thrown errors are copied into document headers (`react-router` server runtime `getDocumentHeadersImpl`). The root route exports security headers (`apps/web/app/root.tsx:80-88`, including CSP, Permissions-Policy, Referrer-Policy, Strict-Transport-Security, X-Content-Type-Options, X-Frame-Options), and when a child route exports `headers` it must start from `parentHeaders` or those root headers are replaced. Loader redirects return directly as redirect responses before `getDocumentHeadersImpl` runs, so route `headers` does not apply to 302 redirects. The Card Search route needs a `headers` export to preserve `Retry-After` and `Cache-Control` on thrown 429 responses without dropping root headers on rendered responses.
- `apps/web/server.js:8-18` enables `trust proxy`, so the incoming request URL is built behind Cloud Run's proxy. Cloud Run appends the observed peer address to the right of any incoming `X-Forwarded-For` value; the rightmost entry is the trusted one for direct Cloud Run traffic.
- `infra/index.ts:19-22` owns Firestore database resource setup; `infra/ingest.ts:346-367` shows `gcp.firestore.Field` usage; installed `@pulumi/gcp` 9.23.0 exposes `ttlConfig: {}` on `gcp.firestore.Field` (`infra/node_modules/@pulumi/gcp/firestore/field.d.ts:203-206`). `infra/package.json` has `typecheck` only, no test script.
- `packages/db/package.json` has `test:integration` with `vitest.emulator.config.ts`; `scripts/with-firebase-emulators.sh` runs emulator-backed tests locally and in CI.

## Planning lenses

- **Lenses:** API (Card Search loader request/response contract, router header propagation for document and `.data` responses, 429/503 behavior, verified identity and trusted IP subject handling), Data (Firestore quota document shape, transactional dual-bucket updates, window reset, TTL policy, and emulator coverage), and UI (minimal existing error-boundary status text for the 429 state; no new screen). No new persistence in app data models beyond quota documents.
- **Reused pieces:** existing `rateWindowKey`, `secondsUntilWindowEnd` and store service conventions from `packages/logic/src/tracker-sync/tracker-token-store.ts`; Firestore transactional store pattern from `packages/db/src/tracker-sync/tracker-token-store-firestore.ts`; `getVerifiedUidEffect` from `apps/web/app/lib/auth/identity.server.ts`; `CardFunctionSearch` caches and Live layer in `packages/db/src/queries/card-function-search-live.ts`; route error handling and count-only catch in `apps/web/app/routes/toolbelt.card-search.tsx`; route error boundary `apps/web/app/components/route-error-boundary.tsx`; emulator harness `scripts/with-firebase-emulators.sh`; Pulumi Firestore field pattern in `infra/ingest.ts`.
- **Missing shared pieces:** no generic Card Search quota contract exists. Add the pure quota policy and service tag in logic, and a Firestore quota store layer in db mapped to Slice 1; no new shared quota abstraction for tracker, which keeps its existing implementation. No separate shared IP extraction helper is added outside the Card Search feature unless the spec finds a second caller; final-XFF extraction stays local to the route feature with unit tests.

## Slices

### Slice 1: Define quota policy, Firestore store, and TTL retention

- **Value:** The app has a cross-instance quota contract with deterministic hourly windows, transactional dual-bucket enforcement, and bounded document retention.
- **Scope:** new pure quota module in `packages/logic` (constants, window/retry helpers, subject/key helpers, `CardSearchQuotaStore` tag, `CardSearchQuotaStoreError`, `CardSearchQuotaExceededError` with `{ bucket, retryAfterSeconds }`) exported from logic index; new Firestore store in `packages/db` with hashed uid and IP documents writing `{ count, expireAt, windowKey }` and a layer; Pulumi Firestore TTL field resource for `cardSearchQuota.expireAt` in infra; unit tests for pure window behavior and emulator integration tests for store transactions and TTL field.
- **Behavior and failure paths:** uid and IP buckets enforce 60 and 600 per UTC hour; both buckets must allow when uid exists; uid-limited returns `CardSearchQuotaExceededError` bucket `uid`, IP-only limited returns bucket `ip`, both-limited returns bucket `uid`; over-limit returns `retryAfterSeconds` to hour end without incrementing; concurrent transactions cannot overrun limits; a missing or new window starts at 1; new hour resets count; `expireAt` is 24 hours after write; quota store read/write errors map to typed store error; raw uid/IP not stored.
- **Acceptance criteria:** logic unit tests cover window key, retry seconds across hour boundaries, constants, key derivation, errortag shapes, and TTL duration; Firestore emulator tests cover allowed first call, uid limit returning bucket uid, IP-only pre-cookie limit returning bucket ip, dual-bucket both-limited returning bucket uid, no increment on limit, window reset, `expireAt` timestamp, hashed document contents, concurrent consume requests not exceeding the limit, and an injected Firestore transaction/read failure mapping to `CardSearchQuotaStoreError`; infra typecheck passes and diff shows one `gcp.firestore.Field` TTL resource with `ttlConfig: {}`; `pnpm --filter @pokedojo/logic test`, targeted db tests, `pnpm --filter infra typecheck`, and `bash scripts/with-firebase-emulators.sh pnpm --filter @pokedojo/db test:integration` pass.
- **Verification:** `pnpm --filter @pokedojo/logic test`; `pnpm --filter @pokedojo/db exec vitest run`; `bash scripts/with-firebase-emulators.sh pnpm --filter @pokedojo/db test:integration`; `pnpm --filter infra typecheck`; `pnpm typecheck`.
- **Docs updates:** None. Quota constants live in the pure logic module and plan/report; operator notes for tuning are recorded in the final ticket body.
- **Depends on:** None.
- **Rollback or stop:** Revert slice; no migration or deployed state; TTL resource can be removed and stale quota docs deleted manually if needed. Stop if Firestore transactions cannot atomically enforce both buckets within emulator tests, if `gcp.firestore.Field` TTL config cannot target `cardSearchQuota.expireAt`, or if logic package cannot host a pure service contract without dependency change.

### Slice 2: Charge quota before cache-miss paid calls and propagate quota failures

- **Value:** Paid parser and embedding calls never run without a consumed shared quota unit, while cache hits and facet-only searches stay free and quota failures return explicit 429/503 instead of degraded results.
- **Scope:** extend `CardFunctionSearchDeps` with required quota store dependency and `CardFunctionSearch.search` with required request context `{ ip, now, uid }`; restructure `cachedParse` and `cachedEmbed` so provider failure fallback is narrow and quota limit/store failures are never caught there; charge once per search invocation immediately before `parser.parse` or `vertex.embedText` cache misses; exclude `CardSearchQuotaExceededError` and `CardSearchQuotaStoreError` from the final catch-all wrapper; wire Firestore quota layer into `CardFunctionSearchLive`; export errors/tags from `packages/db`; update existing unit/integration/route test fixtures for the new context and quota dependency; remove/redact free-text from existing debug log.
- **Behavior and failure paths:** cache hit in both parse and embed consumes zero; parser miss and embed miss in one request consume one; parse hit plus embed miss consumes one; materialized embed miss consumes one; facet-only with no free text and `count=0` consume zero; limit failure at parser and embed sites preserves `CardSearchQuotaExceededError` bucket/retry and stops before paid call; store failure stops before paid call at both sites; quota failures escape final wrapper unchanged; provider parse/embed failure still falls back as before after consuming; existing search ranking and responses unchanged on allowed requests; debug/quota logs contain no raw query text.
- **Acceptance criteria:** `card-function-search-live.test.ts` keeps its 34 tests and adds tests proving zero charge on cache hits/facet-only, one charge per search with both misses, charge before parser and before embed, materialized embed miss charge, limit at parser and embed sites with no paid calls and preserved bucket, store failure at both sites with no paid calls, provider fallback still works, quota failures keep their tags, and captured logs contain no query text; `card-function-search.integration.test.ts` keeps its 5 tests passing with fake quota context; `CardFunctionSearchLive` typechecks with every dependency provided; `pnpm --filter @pokedojo/db test` and `pnpm typecheck` pass.
- **Verification:** `pnpm --filter @pokedojo/db exec vitest run src/queries/card-function-search-live.test.ts src/queries/card-function-search.integration.test.ts` with expected baseline 34 + 5 plus new cases; `pnpm --filter @pokedojo/db test`; `pnpm --filter @pokedojo/db typecheck`; `pnpm typecheck`.
- **Docs updates:** None.
- **Depends on:** Slice 1.
- **Rollback or stop:** Revert slice; no persistence change. Stop if request context cannot reach cache-miss points without changing unrelated callers or if quota failures cannot remain distinct from packet/provider failures without changing search fallback semantics.

### Slice 3: Wire loader trust, 429 responses, router headers, and logging

- **Value:** Visitors see normal Card Search results on allowed queries, a clean `429` with `Retry-After` and friendly message when over quota on document and single-fetch requests, and count-only refreshes never error the page; operators can see limited requests without raw query text.
- **Scope:** Card Search loader reads verified uid via existing identity helper, extracts the final `X-Forwarded-For` token as IP with `isIP` validation and unknown fallback, passes request context to search, throws `Response` with status `429`, friendly status text, `Retry-After`, and `Cache-Control: no-store`, maps quota store failure to `503`, catches limit and store failure for `count=1` as empty count sentinel, exports route `headers` starting from `parentHeaders` and adding `Retry-After` and `Cache-Control` from `errorHeaders` or `loaderHeaders`, logs structured limited warning without raw query/uid/IP text; route unit tests and router server-handler tests for document and `.data` requests.
- **Behavior and failure paths:** first query allowed with uid and IP context; pre-cookie request passes `uid: null` and trusted IP; spoofed leading XFF entries are ignored and two different leading values with same final IP map to one bucket; final invalid token with a valid attacker leading token uses unknown fallback rather than leading token; missing/invalid header uses unknown fallback; `429` includes exact retry seconds, status text, no-store, and no paid/query call; route limited log includes bucket kind and retry seconds for uid, IP, and both-limited cases and no raw query/uid/IP; document response and `/toolbelt/card-search.data` response both include `Retry-After` and `Cache-Control`; root security headers (CSP, Permissions-Policy, Referrer-Policy, Strict-Transport-Security, X-Content-Type-Options, X-Frame-Options from `root.tsx`) remain present on allowed 200 and 429 rendered document responses; redirect 302 responses retain existing behavior and are not asserted to carry route-added headers; `count=1` limited returns `NO_COUNT` with normal 200; store failure returns 503 for interactive and empty count for count-only; blank query and facet-only continue without error; captured logs contain no raw query text, uid, or IP.
- **Acceptance criteria:** route tests keep 10 baseline tests and add cases for allowed uid request, pre-cookie IP-only request, spoofed leading XFF ignored/final token used, final invalid token with valid leading token uses unknown, missing forwarded header fallback, 429 response status/statusText/headers from `CardSearchQuotaExceededError` bucket uid/ip/both, limited log fields for uid/ip/both, `count=1` limit degradation, quota store 503, and no raw text in captured logs; router server-handler test proves `Retry-After` and `Cache-Control` on both `/toolbelt/card-search?...` document 429 request and `/toolbelt/card-search.data?...` 429 request and root security headers on allowed 200 and 429 rendered document responses; direct loader tests updated for new search context argument; targeted route suite passes; `pnpm lint`, `pnpm typecheck`, and `pnpm test` pass.
- **Verification:** `pnpm --filter web exec vitest run app/features/card-search/card-search-route.test.ts app/features/card-search/card-search-route-response.test.ts` (new router-level test file, exact name pinned in spec); then full `pnpm lint`, `pnpm typecheck`, `pnpm test`; after dev deploy and before production release, run dev readback gate with spoofed leading XFF values confirming one IP bucket and check 429 headers on document and `.data` responses; stop production release if readback fails.
- **Docs updates:** None in repo; ticket follow-up records chosen limits, operator tuning watch items, and dev header readback evidence.
- **Depends on:** Slice 2.
- **Rollback or stop:** Revert slice commits; no data migration. Stop if loader cannot attach headers to document and single-fetch error responses via route `headers` with React Router 8.3.1, if rightmost XFF does not match Cloud Run peer in dev readback, or if pre-cookie behavior cannot avoid a strict shared-IP block.

## Risks and stop points

- **Client IP trust relies on Cloud Run proxy header behavior:** only the final XFF token is used and validated, assumed to be the proxy-appended peer; spoofed leading entries are ignored. Stop before production release if the dev deploy readback gate shows a caller can control the final entry or if the header is absent; adjust to Express `request.ip` with trust proxy hop count or another trusted header with evidence.
- **Quota error propagation:** existing provider fallback and catch-all can swallow quota errors; Slice 2 must test limit and store failure at parser and embed sites plus provider fallback. Stop if any quota failure reaches a paid call or returns a degraded 200.
- **Router response headers and root security headers:** React Router 8.3.1 drops non-cookie headers on thrown error document responses without a route `headers` export, and a route `headers` function replaces parent headers unless it starts from `parentHeaders`; loader redirects return before `headers` runs so redirects do not carry route-added headers. Slice 3 must prove both document and `.data` 429 responses carry `Retry-After` and `Cache-Control` and allowed 200 plus 429 rendered document responses preserve root security headers. Stop if server-handler tests cannot preserve them; return a data response or adjust route response shape rather than accepting header loss.
- **Firestore latency on paid misses:** adds one transaction before paid work; accepted for paid-miss-only charging. Stop if emulator tests or local timing show transaction contention blocks normal interactive use; consider separate store or edge enforcement follow-up.
- **Anonymous uid rotation:** uid quota is bypassable by minting new anonymous accounts; IP bucket bounds single-IP abuse and shared-network limit is intentionally loose. Monitor limited logs after rollout; edge controls are a later decision.
- **Quota document retention:** TTL policy depends on Pulumi deploy of the Firestore field; writes also set `expireAt`. Stop if `gcp.firestore.Field` TTL cannot target collection `cardSearchQuota` or if Pulumi preview shows unrelated Firestore field changes. Coordinate `infra/index.ts` change with active #605 branch touching the same file.
- **Log privacy:** existing debug log prints `freeText`; Slice 2 must redact it and tests must assert no query text in logs, including new quota logs. No uid or IP in logs.
- **Scope overlap:** no changes to tracker sync throttle, builder search, or shared capped readers; #625 owns dedupe. Stop if the work requires changing tracker token store contracts. Coordinate `infra/index.ts` edit with #605.

## Open questions

None.
