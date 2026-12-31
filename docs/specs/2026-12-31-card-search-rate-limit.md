---
title: Rate-limit paid Card Search queries across Cloud Run instances
status: superseded
date: 2026-12-31
---

# Rate-limit paid Card Search queries across Cloud Run instances

## Source

- Ticket: https://github.com/cdierkens/pokedojo/issues/630
- Plan: `docs/plans/2026-12-31-card-search-rate-limit.md` (status active; approved by Chris on 2026-12-31 with "approved!")
- Plan challenge: `docs/reports/challenge-artifact-plan-2026-12-31-card-search-rate-limit-round-4.report.json` (pass/proceed, confidence 87, 0 findings, 0 missing audits; human-authorized fourth round)
- Glossary and ADRs: None new. Existing server-verified identity ADR remains unchanged. No new ADR required.

## Change summary

Implement the approved plan mechanically:

1. Add pure Card Search quota contract/constants/errors in `packages/logic`.
2. Add a Firestore transactional quota store in `packages/db` keyed by hashed uid and IP with `expireAt` and an infra TTL field.
3. Extend `CardFunctionSearch` to require quota context and quota store; charge once per search request only before cache-miss parser or embed provider calls; keep quota failures distinct from provider fallback and generic search errors; redact free-text debug logging.
4. Wire the Card Search loader with verified uid, final-token `X-Forwarded-For` IP extraction, 429 `Response` with `Retry-After`/`Cache-Control`/statusText, route `headers` preserving `parentHeaders`, count-only degradation, 503 fail-closed store error mapping, and structured limited logging.
5. Add logic, db unit, emulator, route, and router-level tests.

## Code touchpoints

### `packages/logic/src/card-function/quota.ts` (new)

- Export constants:
  - `CARD_SEARCH_QUOTA_UID_LIMIT_PER_HOUR = 60`
  - `CARD_SEARCH_QUOTA_IP_LIMIT_PER_HOUR = 600`
  - `CARD_SEARCH_QUOTA_RETENTION_MS = 24 * 60 * 60 * 1000`
- Export type `CardSearchQuotaBucket = "uid" | "ip"`.
- Export interface `CardSearchQuotaContext = { readonly uid: string | null; readonly ip: string; readonly now: number }`.
- Export `CardSearchQuotaExceededError extends Data.TaggedError("CardSearchQuotaExceededError")<{ readonly bucket: CardSearchQuotaBucket; readonly retryAfterSeconds: number }>`.
- Export `CardSearchQuotaStoreError extends Data.TaggedError("CardSearchQuotaStoreError")<{ readonly cause?: unknown; readonly message: string }>`.
- Export interface `CardSearchQuotaStoreService { readonly consume: (context: CardSearchQuotaContext) => Effect.Effect<void, CardSearchQuotaExceededError | CardSearchQuotaStoreError> }`.
- Export `CardSearchQuotaStore` using the class-extends tag pattern like `TrackerTokenStore`: `export class CardSearchQuotaStore extends Context.Tag("CardSearchQuotaStore")<CardSearchQuotaStore, CardSearchQuotaStoreService>() {}`.
- Reuse `rateWindowKey` and `secondsUntilWindowEnd` from `../tracker-sync/tracker-token-store.js`; do not duplicate window arithmetic.
- Export everything from `packages/logic/src/card-function/index.ts` (which is re-exported by root logic index).

### `packages/db/src/queries/card-search-quota-firestore.ts` (new)

- Collection name `cardSearchQuota`.
- Export `hashCardSearchQuotaSubject(bucket: CardSearchQuotaBucket, subject: string): string` returning `${bucket}_${sha256hex(`${bucket}:${subject}`)}` using `node:crypto` `createHash`.
- Export `makeFirestoreCardSearchQuotaStore(db: Firestore): CardSearchQuotaStoreService`.
  - `consume({ ip, now, uid })` runs one `db.runTransaction(fn, { maxAttempts: 10 })` wrapped in `Effect.tryPromise`; catch maps any thrown cause to `CardSearchQuotaStoreError({ cause, message: "card search quota consume failed" })`.
  - Transaction: compute `windowKey = rateWindowKey(now)`, `expireAt = Timestamp.fromMillis(now + CARD_SEARCH_QUOTA_RETENTION_MS)`, uid key when `uid !== null`, ip key always. Build refs in order `[uidRef?, ipRef]` where each doc is `db.collection("cardSearchQuota").doc(hashCardSearchQuotaSubject(bucket, subject))`. Read all docs in one `tx.getAll(...refs)` before any writes.
  - For each snapshot: current count = `snapshot.exists && snapshot.get("windowKey") === windowKey && typeof snapshot.get("count") === "number" ? snapshot.get("count") : 0`.
  - Check uid first: if uid exists and uid count >= `CARD_SEARCH_QUOTA_UID_LIMIT_PER_HOUR`, return `"limited-uid"` without writing. Then if ip count >= `CARD_SEARCH_QUOTA_IP_LIMIT_PER_HOUR`, return `"limited-ip"` without writing.
  - On allowed: `tx.set(ref, { count: currentCount + 1, expireAt, windowKey })` for every ref; return `"allowed"`.
  - Map transaction result: `"limited-uid"` -> `Effect.fail(new CardSearchQuotaExceededError({ bucket: "uid", retryAfterSeconds: secondsUntilWindowEnd(now) }))`; `"limited-ip"` -> same with `bucket: "ip"`; `"allowed"` -> `Effect.void`.
- Export `CardSearchQuotaStoreLayer = Layer.effect(CardSearchQuotaStore, Effect.map(FirestoreClient, ({ db }) => makeFirestoreCardSearchQuotaStore(db)))` and `CardSearchQuotaStoreLive = CardSearchQuotaStoreLayer.pipe(Layer.provide(FirestoreClientLive))`.
- Export `makeFirestoreCardSearchQuotaStore`, `CardSearchQuotaStoreLayer`, `CardSearchQuotaStoreLive` from `packages/db/src/index.ts`; export `hashCardSearchQuotaSubject` from module for emulator tests (not required root export).

### `infra/index.ts`

- Add one Pulumi Firestore field TTL resource beside existing Firestore resources:
  ```ts
  new gcp.firestore.Field("card-search-quota-ttl", {
      project,
      database: firestoreDb.name,
      collection: "cardSearchQuota",
      field: "expireAt",
      ttlConfig: {},
  });
  ```
- Do not alter existing Firestore resources or other infra.

### `packages/db/src/queries/card-function-search.ts`

- Import `type CardSearchQuotaContext`, `type CardSearchQuotaExceededError`, `type CardSearchQuotaStoreError` from `@pokedojo/logic`.
- Change `CardFunctionSearch.search` signature to `(query: CardFunctionQuery, context: CardSearchQuotaContext) => Effect.Effect<CardFunctionSearchResponse, CardFunctionSearchError | CardSearchQuotaExceededError | CardSearchQuotaStoreError | RulesetNotPopulatedError>`.

### `packages/db/src/queries/card-function-search-live.ts`

- Add `readonly quota: CardSearchQuotaStoreService` to `CardFunctionSearchDeps`.
- Import quota types and `CardSearchQuotaStore` tag. In `search: (query, context) => Effect.gen(...)`:
  - Keep `parseCache`, `embedCache`, `cacheSet`, `getEntries`, `getPlayRates`, pool, ruleset validation, response shape, and ranking logic unchanged.
  - Create local `let charged = false` per search invocation and `chargeOnce = Effect.suspend(() => { if (charged) return Effect.void; charged = true; return quota.consume(context); })`; quota failures fail the search immediately before any paid call. One `search` invocation charges at most once across parser and embed.
  - Replace outer `cachedParse` and `cachedEmbed` with per-search helpers returning `Effect.Effect<null | ParsedCardFunctionQuery, CardSearchQuotaExceededError | CardSearchQuotaStoreError>` and `Effect.Effect<null | readonly number[], CardSearchQuotaExceededError | CardSearchQuotaStoreError>` respectively:
    - On cache hit: return hit without charge.
    - On miss: `yield* chargeOnce` first, then run `parser.parse(text).pipe(Effect.either)` or `vertex.embedText(text).pipe(Effect.either)`. `Left` returns `null` (provider failure fallback unchanged; not cached); `Right` caches with `cacheSet` and returns value.
  - Non-materialized non-empty `text` calls `parsed = yield* cachedParse(text)` (null on provider failure).
  - Phase 1 dense branch for non-empty `freeText`: `Effect.gen(function* () { const vec = yield* cachedEmbed(freeText); if (vec === null) return []; return yield* index.search(vec, DENSE_TOPK).pipe(Effect.catchTag("EmbeddingIndexError", () => Effect.succeed([]))); })`. Do not wrap this branch in `Effect.either`; quota failures propagate, embed provider failure returns `[]` through `null`, and dense index `EmbeddingIndexError` still degrades to `[]` as baseline test `degrades gracefully when the dense index fails` expects.
  - Change existing debug log to remove free text: keep function list/tilt/facets and use token count instead, e.g. `cardSearch parsed: functions=[...] tokens=${tokens.length} tilt=${effectiveTilt} facetsActive=${facetsActive}`. No `freeText` value in any log line.
  - Final wrapper catch-all predicate excludes `RulesetNotPopulatedError`, `CardSearchQuotaExceededError`, and `CardSearchQuotaStoreError`; all other failures wrap into `CardFunctionSearchError` as before.
- Update `makeCachedSearch` to fetch `CardSearchQuotaStore` from Effect context and pass `quota` into `makeCardFunctionSearch`; add `Layer.provide(CardSearchQuotaStoreLive)` to `CardFunctionSearchLive` pipe. `CardFunctionSearchLive` stays `Layer.Layer<CardFunctionSearch, unknown, never>`.

### `apps/web/app/features/card-search/quota-subject.server.ts` (new)

- Server-only module (`.server.ts` convention like `identity.server.ts`) so `node:net` is not bundled into the client route module.
- Export `CARD_SEARCH_UNKNOWN_IP = "unknown"`.
- Export `clientIpForQuota(headers: Pick<Headers, "get">): string`:
  - Read `headers.get("x-forwarded-for")`; if `null` or trimmed empty return `CARD_SEARCH_UNKNOWN_IP`.
  - Split by comma; take only the final entry trimmed.
  - Validate only the final entry with `isIP` from `node:net`; return it if `isIP(last) !== 0`, else `CARD_SEARCH_UNKNOWN_IP`. Never fall back to earlier entries.

### `apps/web/app/routes/toolbelt.card-search.tsx`

- Imports: add `Option` from effect, `HeadersFunction` type from react-router, `getVerifiedUidEffect` and `IdentityVerifierLive` from `~/lib/auth/identity.server`, `clientIpForQuota` from `~/features/card-search/quota-subject.server`. Do not import quota error classes into the route; catch typed tags already present on `CardFunctionSearch.search` failure union via `Effect.catchTag`/`Effect.catchTags` keys and access `error.bucket`/`error.retryAfterSeconds` from inferred error type (avoids noUnusedLocals failures).
- Loader program:
  - Build quota context inside Effect: `const uid = yield* getVerifiedUidEffect(request).pipe(Effect.map(Option.getOrNull))`, `const ip = clientIpForQuota(request.headers)`, `const now = Date.now()`, then call `search.search(query, { ip, now, uid })`.
  - Keep query object exact as current.
  - Wrap program result into `{ _tag: "search" as const, response }` for normal/count path.
  - For `countOnly`: catch tags `CardFunctionSearchError`, `RulesetNotPopulatedError`, `CardSearchQuotaExceededError`, `CardSearchQuotaStoreError`; all return `{ _tag: "search", response: NO_COUNT }`. For `CardSearchQuotaExceededError` log warning `"card-search rate limited"` with `{ bucket: error.bucket, retryAfterSeconds: error.retryAfterSeconds }`; store failure log warning `"card-search count failed"` with error.
  - For non-count: catch `CardSearchQuotaExceededError` after logging warning `"card-search rate limited"` with `{ bucket: error.bucket, retryAfterSeconds: error.retryAfterSeconds }` and return `{ _tag: "limited" as const, retryAfterSeconds: error.retryAfterSeconds }`. Do not catch it as generic failure; `runLoader` should not see it.
  - Provide `Layer.merge(CardFunctionSearchLive, IdentityVerifierLive)` to guarded pipe; errorMap `{ RulesetNotPopulatedError: 422, CardSearchQuotaStoreError: 503 }`.
  - After `runLoader`, if outcome `_tag === "limited"` throw a `Response` with status `429`, `statusText: "Card Search is busy. Try again shortly."`, headers `{ "Cache-Control": "no-store", "Retry-After": String(outcome.retryAfterSeconds) }`; include project-standard eslint-disable comment for thrown Response in route loader (like `run-effect.ts`). Otherwise `response = outcome.response` and keep redirect/materialized logic unchanged.
- Export route headers:
  ```ts
  export const headers: HeadersFunction = ({ errorHeaders, loaderHeaders, parentHeaders }) => {
    const merged = new Headers(parentHeaders);
    const source = errorHeaders ?? loaderHeaders;
    for (const name of ["Cache-Control", "Retry-After"]) {
      const value = source?.get(name);
      if (value !== null && value !== undefined) merged.set(name, value);
    }
    return merged;
  };
  ```
- Do not change component markup, flag check, meta, or success response shape.

### `scripts/commands/cards.ts`

- Update the only other production `CardFunctionSearch.search` caller at line 310 to pass request context: `search.search({ limit: 20, ruleset: selectedRuleset, text: searchFunctions.value }, { ip: "cli", now: Date.now(), uid: null })`. `CardFunctionSearchLive` provides the Firestore quota store so CLI searches use the CLI IP bucket bound; no no-op quota layer needed. Add `scripts` to the typecheck verification since it is a workspace package.

### Test files

- New `packages/logic/src/card-function/quota.test.ts`:
  - constants values and retention 24h.
  - `CardSearchQuotaExceededError` carries bucket/retry; `CardSearchQuotaStoreError` carries message/cause.
  - shared window helpers used through quota store contract? At least assert `rateWindowKey`/`secondsUntilWindowEnd` behavior remains covered; test that `secondsUntilWindowEnd` returns expected 1800 at `Date.UTC(2026,9,12,14,30)` and window key `2026101214`.
- New `packages/db/src/queries/card-search-quota-firestore.emulator.test.ts` (`describeEmulator` skipped when `FIRESTORE_EMULATOR_HOST` absent; random suffix uid/ip; use direct Firestore seed helper writing hashed doc `{ count, expireAt, windowKey }` for limit-minus-one states; give each emulator test explicit 30_000 ms timeout):
  1. first `consume` creates hashed docs (raw uid/ip not in doc id/data), count 1, windowKey, `expireAt.toMillis() === now + 24h`.
  2. seed uid count 59 and empty ip doc for the hour; first consume succeeds -> uid count 60, ip count 1; second consume fails `CardSearchQuotaExceededError` bucket `uid`, retryAfterSeconds 1800 at `14:30` UTC, counts stay uid 60/ip 1 (limit call does not increment either).
  3. uid null pre-cookie: seed ip count 599; first consume succeeds count 600; second fails bucket `ip` retryAfterSeconds 1800; no uid doc created.
  4. both limited returns bucket `uid` first; seed uid count 60 and ip count 600 for same hour, call consume, assert Left bucket uid and counts unchanged.
  5. seed count 60 for hour `2026101214`; consume at `2026-10-12T15:00:00Z` resets that same doc to count 1 and windowKey `2026101215`; then write count 59 for hour `2026101215`; consume at `2026-10-12T15:30:00Z` succeeds -> count 60; consume again at `15:30:00Z` fails `CardSearchQuotaExceededError` bucket `uid` with `retryAfterSeconds: 1800`.
  6. concurrency at boundary: seed uid count 59 and ip count 0, launch exactly 2 concurrent `consume` calls via `Effect.all([Effect.either(store.consume(ctx)), Effect.either(store.consume(ctx))], { concurrency: 2 })`; assert exactly one Right, one Left `CardSearchQuotaExceededError` bucket uid, final uid count 60; 30s timeout.
  7. injected Firestore failure: build store with test double whose `runTransaction` rejects with Error("boom") (cast at test boundary to Firestore) -> `CardSearchQuotaStoreError`.
- Update `packages/db/src/queries/card-function-search-live.test.ts` (baseline 34 tests):
  - Add quota fake to `Fixture` helper (call counter + injectable `consume` effect) in `deps`; add `defaultQuota` allowing consume that records contexts; add `ctx` helper `{ ip: "203.0.113.9", now: Date.UTC(2026,9,12,14,30), uid: "uid-1" }`; update every `.search(query)` call to `.search(query, ctx)`; update the existing `memoizes the search service across separate provides` test's `Layer.mergeAll` to add `Layer.succeed(CardSearchQuotaStore, deps.quota)` and import `CardSearchQuotaStore`; update existing cache test to also assert one quota call for repeat query. Keep the existing dense-index-failure test passing.
  - Add tests: cache hit consumes zero on repeat search after first (quota calls 1 across two identical searches); parser+embed both miss consumes exactly once; parser cached plus embed miss (first embed fails causing retry, second search parser hit embed miss) consumes twice total; materialized free-text embed miss consumes once and facet-only consumes zero; uid limit before parser prevents parser/embed calls and preserves bucket uid; IP limit before embed on materialized free-text prevents embed call and preserves bucket ip; quota store failure at parser and embed sites prevents paid calls and preserves `CardSearchQuotaStoreError`; provider parse/embed failure still falls back after consuming; log-redaction test uses `Logger.replace(Logger.defaultLogger, captureLogger)` plus `Logger.withMinimumLogLevel(LogLevel.Debug)`, parser fixture returns `freeTextForVector: "secret query"` for search text `"secret query"`, asserts the captured `cardSearch parsed` debug line contains `tokens=2` and no captured line contains `"secret query"` or `"freeText="`.
- Update `packages/db/src/queries/card-function-search.integration.test.ts` (baseline 5 tests): add fake quota service/deps and pass `ctx` to all 5 search calls; expect 5 passing.
- New `apps/web/app/features/card-search/quota-subject.server.test.ts` (node env): cases single IP; comma list returns final IP; two different leading values with same final IP return same final; final invalid with valid leading returns `"unknown"`; missing header returns `"unknown"`; IPv6 final returns IPv6; whitespace trimmed.
- Update `apps/web/app/features/card-search/card-search-route.test.ts` (baseline 10 tests):
  - Change searchMock signature to accept `(query, context)` and failure union include quota errors; update all expected calls to include second context arg using fixed `Date.now` spy `NOW = Date.UTC(2026,9,12,14,30)`; default `{ ip: "unknown", now: NOW, uid: null }`.
  - Add tests: x-forwarded-for leading spoof + final IP passes `{ ip: "203.0.113.9", ... }`; final invalid with valid leading passes `unknown`; verified cookie uid via mocked `getVerifiedUidEffect` (or identity helper) passes uid; quota limit uid/ip/both -> thrown `Response` status 429, `statusText "Card Search is busy. Try again shortly."`, `Retry-After` exact seconds, `Cache-Control: no-store`, and captured log includes `{ bucket, retryAfterSeconds }` with no raw query/uid/ip; count=1 quota limit and store failure degrade to NO_COUNT 200 and limited log; quota store failure non-count -> 503 thrown response via runLoader; blobs no raw text in logs.
  - Export/import route `headers` function and test directly: parent CSP/HSTS etc preserved; adds Cache-Control/Retry-After from errorHeaders or loaderHeaders; empty source returns parent headers unchanged.
- New `apps/web/app/features/card-search/card-search-route-response.test.ts`:
  - Top of file: `// @vitest-environment node`.
  - Module mocks before imports: `vi.mock("~/features/auth/AccountMenu", () => ({ AccountMenu: () => null }))`; `vi.mock("~/lib/firebase.client", () => ({ auth: {}, ensureUser: vi.fn(), resetAuthBootstrap: vi.fn() }))`; partial `@pokedojo/db` mock replacing `CardFunctionSearchLive` with a Layer.succeed mock search like sibling `card-search-route.test.ts` (so no live db/Firestore).
  - Router-level test using React Router `createRequestHandler` from `react-router` with a minimal test `ServerBuild` fixture. Exact fixture fields:
    - `entry: { module: { default: (_request, responseStatusCode, responseHeaders) => new Response("ok", { status: responseStatusCode, headers: responseHeaders }) } }`
    - `routes: { root: { id: "root", path: "", caseSensitive: false, module: { default: () => null, headers: rootHeaders } }, "routes/toolbelt.card-search": { id: "routes/toolbelt.card-search", parentId: "root", path: "toolbelt/card-search", caseSensitive: false, module: { default: () => null, ErrorBoundary: routeErrorBoundary, headers: routeHeaders, loader: routeLoader } } }` where `rootHeaders` is imported `headers` from `~/root`, and `routeHeaders`, `routeLoader`, `routeErrorBoundary` are imported from the Card Search route module. Including the child `ErrorBoundary` is required so thrown 429 responses stay on the Card Search route match and its `headers` function runs.
    - `assets: { entry: { imports: [], module: "/entry.client.js" }, routes: {}, url: "/manifest.js", version: "test" }`, `publicPath: "/"`, `assetsBuildDirectory: "build/client"`, `future: {}`, `ssr: true`, `isSpaMode: false`, `prerender: []`, `routeDiscovery: { mode: "initial", manifestPath: "/manifest.json" }`.
  - Requests and stubs:
    - Document 429: `GET /toolbelt/card-search?q=heal&ruleset=standard` with search stub failing `CardSearchQuotaExceededError({bucket:"uid", retryAfterSeconds: 1800})` -> status 429, `Retry-After: 1800`, `Cache-Control: no-store`, root security headers (CSP/Permissions-Policy/Referrer-Policy/Strict-Transport-Security/X-Content-Type-Options/X-Frame-Options).
    - Single-fetch 429: `GET /toolbelt/card-search.data?q=heal&ruleset=standard` with same failing stub -> status 429 and includes `Retry-After: 1800` and `Cache-Control: no-store` (root headers may be present; assert quota headers only).
    - Document 200: `GET /toolbelt/card-search?fn=gust&ruleset=standard` (facet-only, no redirect) with successful search stub -> status 200 and includes all root security headers.
    - Redirect 302: `GET /toolbelt/card-search?q=heal&ruleset=standard` with success parsed response stub -> status 302 and Location materialized URL; do not assert route-added headers on 302.

### `infra/index.ts` test/verification

- No infra test framework; verify `pnpm --filter infra typecheck` and inspect diff for one `gcp.firestore.Field` `ttlConfig: {}` for collection `cardSearchQuota` field `expireAt`.

## Data and interface shapes

- Quota doc id: `uid_<sha256("uid:"+uid)>` or `ip_<sha256("ip:"+ip)>` in collection `cardSearchQuota`.
- Quota doc fields: `{ count: number, expireAt: Firestore Timestamp, windowKey: string }`, `windowKey` UTC `YYYYMMDDHH`, `expireAt = Timestamp.fromMillis(now + 86_400_000)`.
- Limits: uid 60/hour, ip 600/hour; uid checked before ip; 429 `Retry-After` = `secondsUntilWindowEnd(now)`.
- `CardSearchQuotaContext`: `{ uid: null | string; ip: string; now: number }`.
- Errors: `CardSearchQuotaExceededError { bucket: "uid" | "ip"; retryAfterSeconds: number }`, `CardSearchQuotaStoreError { cause?: unknown; message: string }`.
- HTTP: limited non-count `429` with `statusText "Card Search is busy. Try again shortly."`, `Cache-Control: no-store`, `Retry-After: <seconds>`; limited/store-failed count-only returns 200 with NO_COUNT shape; store failure non-count `503`.
- Route `headers` starts from `parentHeaders` (root CSP etc), adds `Cache-Control`/`Retry-After` from `errorHeaders ?? loaderHeaders` when present. No cookie/auth/schema/library change.

## Test cases

1. Logic quota constants/errors/window helpers.
2. Emulator store tests 1-7 above cover hashed doc shape/expireAt, uid/IP limits, retry seconds, pre-cookie, both-limited uid precedence, no increment on limit, hour reset, concurrency no overrun, store failure mapping.
3. CardFunctionSearch unit tests cover zero/one charge semantics, parser and embed charge sites, materialized/facet cases, limit error propagation with bucket, store failure propagation, provider fallback after charge, dense index failure degradation preserved, log redaction; existing 34 tests updated (including quota layer in memoize test) and pass.
4. Integration suite 5 tests updated for context/quota and pass.
5. quota-subject server tests cover final-token extraction, spoofed leading values, invalid final fallback, missing header, IPv6, whitespace, and node:net server-only module placement.
6. Route tests cover context uid/IP/now, spoofed XFF, cookie-less, 429 documented headers/statusText/log fields for uid/ip/both, count=1 quota/store degradation, 503 store failure, no raw query/uid/ip in logs, headers export merge/preserve; existing 10 tests updated and pass.
7. Router response tests prove 429 headers on document and `.data` responses and root security headers on allowed 200 and 429 rendered docs; redirect response retains existing behavior.
8. Infra typecheck and TTL resource diff check pass.
9. Manual QA release-stage: normal anonymous Card Search query returns results; controlled limited query returns 429 with usable Retry-After; materialized refresh/facet stays responsive; logs identify limited requests without raw query text; dev readback with spoofed leading X-Forwarded-For values shows one IP bucket and 429 headers on document and `.data`; stop before production release if dev readback fails.

## Verification commands

Run from ticket worktree `fix/630-card-search-rate-limit` after implementation:

- `pnpm --filter @pokedojo/logic test` -> passes quota tests and existing logic tests.
- `pnpm --filter @pokedojo/db exec vitest run src/queries/card-function-search-live.test.ts src/queries/card-function-search.integration.test.ts` -> baseline 34 + 5 tests updated plus new quota behavior tests pass.
- `pnpm --filter @pokedojo/db test` -> all db unit tests pass.
- `bash scripts/with-firebase-emulators.sh pnpm --filter @pokedojo/db test:integration` -> emulator tests including new `card-search-quota-firestore.emulator.test.ts` pass.
- `pnpm --filter web exec vitest run app/features/card-search/quota-subject.server.test.ts app/features/card-search/card-search-route.test.ts app/features/card-search/card-search-route-response.test.ts` -> baseline 10 route tests updated plus new tests pass.
- `pnpm --filter @pokedojo/scripts typecheck` -> pass with updated `scripts/commands/cards.ts` context argument.
- `pnpm --filter infra typecheck` -> pass; `git diff --stat` confirms one TTL field in `infra/index.ts`.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` -> all workspace tasks pass.
- Manual dev readback gate before production release: deploy dev via main merge; use real dev endpoint to verify spoofed leading `X-Forwarded-For` values map to one IP quota bucket (inspect dev Firestore quota doc count for hashed IP or use controlled requests) and verify document and `.data` limited responses include `Retry-After`/`Cache-Control`; record evidence. If not possible, record explicit human acceptance in ticket #630 and stop production release until accepted.

## Docs and generated updates

- No glossary or ADR changes.
- No generated files.
- Ticket #630 body: record plan/spec/implementation/review/release/follow-up gate records, chosen limits/operator tuning notes, and manual QA/readback evidence per stage.

## Rollback and stop points

- Rollback: revert the implementation commits/slices on `fix/630-card-search-rate-limit`; no data migration. Firestore quota docs become unused; TTL removes them; remove Pulumi TTL field if reverting entire infra change. Restore session/route/search behavior from baseline including `scripts/commands/cards.ts` call signature.
- Stop and return to planning if:
  - route `headers` cannot preserve root security headers on allowed/429 rendered docs and quota headers on document and `.data` 429 responses,
  - dev readback shows caller can control final `X-Forwarded-For` entry or header is unreliable,
  - Firestore transaction/emulator concurrency tests cannot enforce limits without overrun or cannot map failures to typed store error,
  - existing provider fallback behavior changes beyond preserving parse/embed fallback,
  - Pulumi TTL field preview/diff conflicts unexpectedly with #605 or shows unrelated changes,
  - any quota failure still reaches a paid provider call or degrades interactive request to 200.
- Stop before production release if dev header/429 readback fails or has not been accepted.

## Open gaps

None.
