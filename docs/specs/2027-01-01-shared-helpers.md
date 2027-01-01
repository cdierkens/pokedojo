---
title: Extract shared helpers and remove duplicate Firestore client and capped reader
status: superseded
date: 2027-01-01
---

# Extract shared helpers and remove duplicate Firestore client and capped reader

## Source

- Ticket: https://github.com/cdierkens/pokedojo/issues/625
- Plan: `docs/plans/2027-01-01-shared-helpers.md`
- Glossary and ADRs: no glossary terms or ADRs added. The explicit slug apostrophe policy is documented in `slugify` JSDoc and tests.
- Ordering dependency: the approved #624 plan (`docs/plans/2027-01-01-package-boundaries.md`, Risks and Slice 2) records landing #624 before #625 to avoid overlapping import rewrites. Ticket #624 is still open, so this spec describes the expected post-#624 layout where `glossary-hygiene.ts` and `tcg-glossary.ts` live in `packages/logic/src`. Before implementing #625, rebase on main after #624 lands and re-check path and line references; if #624 did not land or moved the helpers differently, stop blocked and route the path change back to spec instead of editing an old app path.

## Change summary

Add shared pure `slugify` and unknown-to-record helpers to `@pokedojo/logic` and migrate all local definitions. `slugify` takes an explicit `apostrophes: "separate" | "strip"` option, defaulting to `"separate"`; glossary aggregation and `normalizeGlossaryKey` pass `"strip"`, preserving both production stored-key conventions without migration. `toRecord` returns `{}` for non-records, `toRecordOrNull` returns `null`, and `toRecordFromJson` parses JSON strings and returns `null` on invalid/non-record input; arrays are never records. Remove all three duplicate `@pokedojo/FirestoreClient` declarations and use the canonical `@pokedojo/db` service and `{ db }` shape across ingest, editions, newsletter writing, curate, and tests. Extract one capped stream reader in `apps/web/app/lib` shared by request-body and tracker-sync while preserving both consumers' error types and limits.

## Code touchpoints

### 1. Shared `slugify`

- Add `packages/logic/src/slugify.ts`:
  - `export type SlugifyApostrophePolicy = "separate" | "strip";`
  - `export interface SlugifyOptions { readonly apostrophes?: SlugifyApostrophePolicy; }`
  - `export function slugify(value: string, options: SlugifyOptions = {}): string` lowers the input; when `options.apostrophes === "strip"`, removes straight and curly apostrophes (`/['’]/g`); then replaces `/[^a-z0-9]+/g` with `-` and trims leading/trailing `-`. Default policy is `"separate"` so straight and curly apostrophes become separators through the non-alphanumeric replacement.
  - JSDoc documents both policies and that `"separate"` preserves archetype/profile and matchup baseline IDs while `"strip"` preserves glossary term IDs.
- `packages/logic/src/index.ts`: add `export * from "./slugify.js";`.
- Add `packages/logic/src/slugify.test.ts` with Test cases 1 through 3.
- Replace local `slugify` definitions and remove those functions in:
  - `apps/ingest/src/pokemon-com/rules-parser.ts` (default)
  - `apps/ingest/src/sources/limitless-matchup-source.ts` (default)
  - `apps/ingest/src/sources/youtube-vod-source.ts` (default)
  - `apps/ingest/src/sources/youtube-creators-source.ts` (default)
  - `apps/ingest/src/sources/youtube-community-source.ts` (default)
  - `apps/ingest/src/transform/archetype-profiler/sink.ts` (default)
  - `apps/ingest/src/transform/matchup-baseline/sink.ts` (default)
  - `apps/ingest/src/transform/glossary-refiner/aggregate-terms.ts`: import `slugify` from `@pokedojo/logic`; change `const id = slugify(term.term);` to `const id = slugify(term.term, { apostrophes: "strip" });`.
- Update `normalizeGlossaryKey` in the post-#624 path `packages/logic/src/glossary-hygiene.ts:56-62`: import `slugify` from `./slugify.js` and return `slugify(value, { apostrophes: "strip" })`. Keep the exported function name, parameter, and return type unchanged.
- Update `apps/ingest/src/transform/glossary-refiner/__tests__/aggregate-terms.test.ts` to add the stored glossary key assertion in Test case 4.

### 2. Shared unknown-to-record helper set

- Add `packages/logic/src/record.ts`:
  - `function isRecord(value: unknown): value is Record<string, unknown>`: internal (not exported) predicate, true only for non-null, non-array objects.
  - `export function toRecord(value: unknown): Record<string, unknown>`: if `isRecord(value)`, return `Object.fromEntries(Object.entries(value))`; otherwise return `{}`. No type assertions.
  - `export function toRecordOrNull(value: unknown): Record<string, unknown> | null`: same copy for records, otherwise `null`.
  - `const decodeJson = Schema.decodeUnknownOption(Schema.parseJson(Schema.Unknown));`
  - `export function toRecordFromJson(value: unknown): Record<string, unknown> | null`: when `typeof value === "string"`, decode with `decodeJson`; return `null` when the option is none, otherwise `toRecordOrNull(parsed.value)`; for non-string inputs return `toRecordOrNull(value)`.
  - Export only `toRecord`, `toRecordOrNull`, and `toRecordFromJson`; JSDoc documents array rejection and malformed JSON returning `null`.
- `packages/logic/src/index.ts`: add `export * from "./record.js";`.
- Add `packages/logic/src/record.test.ts` with Test cases 5 through 8.
- Migrate call sites and remove all local `toRecord` definitions:
  - `apps/web/app/features/dojo/GymLeaderPlayer.tsx`: import `toRecord` from `@pokedojo/logic`; keep `const data = toRecord(content);`.
  - `apps/web/app/features/decklist/getDecklistFenceText.ts`: import `toRecord` from `@pokedojo/logic`; remove assertion-based local helper.
  - `apps/ingest/src/editions/creator-history.ts`: import `toRecord` from `@pokedojo/logic`; remove local helper.
  - `apps/ingest/src/seed.ts`: import `toRecord` from `@pokedojo/logic`; remove local helper.
  - `apps/ingest/src/bigquery/schema.ts`: import `toRecordFromJson` from `@pokedojo/logic`; in `toNewsletterItem` use `const meta = toRecordFromJson(row.metadata) ?? {};`; remove local `toRecord` and `safeJsonParse` if no other use remains.
  - `apps/ingest/src/youtube.ts`: import `toRecord` from `@pokedojo/logic`; remove local helper.
  - `apps/ingest/src/transform/glossary-refiner/extract-text.ts`: import `toRecordFromJson` from `@pokedojo/logic`; replace `parseMetadata`/local `toRecord` with `const meta = toRecordFromJson(item.metadata); if (!meta) return undefined;`; remove the local JSON.parse path.
  - `apps/ingest/src/transform/card-normalizer/pass-normalize.ts`: import `toRecord` from `@pokedojo/logic`; remove local helper and keep existing upstream object/array guards.
  - `packages/logic/src/decklist/migration.ts`: import `toRecordOrNull` from `../record.js`; replace `toRecord(raw)` with `toRecordOrNull(raw)` and remove local helper.
  - `packages/db/src/queries/card-function-classifier-firestore.ts`: import `toRecord` from `@pokedojo/logic`; remove local assertion helper.
- Update `apps/ingest/src/transform/glossary-refiner/__tests__/extract-text.test.ts` with the metadata failure-path test in Test case 9.

### 3. Single FirestoreClient service from `@pokedojo/db`

- Delete `apps/ingest/src/firestore-client.ts`.
- Update all 9 non-mock importers to import `FirestoreClient` / `FirestoreClientLive` from `@pokedojo/db`:
  - `apps/ingest/src/pipeline/layers.ts` (both)
  - `apps/ingest/src/pipeline/intermediates.ts` (`FirestoreClient`)
  - `apps/ingest/src/context/decklist-source-firestore.ts` (`FirestoreClient`)
  - `apps/ingest/src/scripts/run-glossary-refiner.ts` (`FirestoreClientLive`)
  - `apps/ingest/src/scripts/run-glossary-define.ts` (`FirestoreClientLive`)
  - `apps/ingest/src/scripts/run-decision-trainer.ts` (both)
  - `apps/ingest/src/index.ts` (`FirestoreClientLive`)
  - `apps/ingest/src/youtube.ts` (`FirestoreClient`)
  - `apps/ingest/src/handlers/transform.ts` (both)
- Update `apps/ingest/src/firestore-client.mock.ts` to import `FirestoreClient` from `@pokedojo/db`; keep `FirestoreClient.of({ db: mock.db })`.
- `apps/ingest/src/editions/store.ts`:
  - Remove the local `FirestoreClient` interface and `Context.GenericTag` declaration at lines 100-106.
  - Import `FirestoreClient` from `@pokedojo/db`; remove `import type { Firestore } from "@google-cloud/firestore";` if unused.
  - In `EditionStoreLive`, change `client.instance.collection(COLLECTION)` to `client.db.collection(COLLECTION)`.
- `apps/ingest/src/editions/creator-history.ts`: import `FirestoreClient` from `@pokedojo/db` instead of `./store.js`; change `client.instance.collection(COLLECTION)` to `client.db.collection(COLLECTION)`.
- `apps/ingest/src/curate-newsletter.ts`: remove `import { Firestore } from "@google-cloud/firestore";`, remove `FirestoreClient` from the editions store import, import `FirestoreClientLive` from `@pokedojo/db`, remove the local `const FirestoreClientLive = Layer.succeed(FirestoreClient, { instance: new Firestore() });` block, and provide the imported `FirestoreClientLive` in the runnable pipeline. Remove `Layer` and `Firestore` imports if no other use remains.
- `apps/ingest/src/transform/newsletter/pass-write.ts`: import `FirestoreClient` from `@pokedojo/db`; change `Layer.succeed(FirestoreClient, { instance: db })` to `Layer.succeed(FirestoreClient, { db })`.
- `apps/ingest/src/editions/__tests__/creator-history.test.ts`: import `FirestoreClient` from `@pokedojo/db` instead of `../store.js`; change `Layer.succeed(FirestoreClient, { instance: mockDb as unknown as Firestore })` to `Layer.succeed(FirestoreClient, { db: mockDb as unknown as Firestore })`.
- Add `apps/ingest/src/editions/__tests__/store.test.ts` with Test case 12.

### 4. Shared capped stream reader

- Add `apps/web/app/lib/capped-stream.ts`:
  - Export `interface CappedStreamErrors<E> { readonly tooLarge: () => E; readonly unreadable: () => E; }`.
  - Implement the current cascade from `request-body.ts`/`envelope.ts` as generic internal helpers: `drainChunks(reader, errors)`, `drainOrFail(reader, drainDeadlineMs, errors)`, `drainBodyOrFail(request, drainDeadlineMs, errors)`, `readChunks(reader, limit, chunks, total, drainDeadlineMs, errors)`.
  - Export `readCappedRequestBody<E>(request: Pick<Request, "body" | "headers">, limit: number, drainDeadlineMs: number, errors: CappedStreamErrors<E>): Effect.Effect<Uint8Array<ArrayBuffer>, E>`:
    - declared `Content-Length` read as `Number(request.headers.get("content-length") ?? "0")`; if `declared > limit`, drain and fail `errors.tooLarge()`. This matches the existing envelope comparison and explicitly rejects non-finite over-limit values such as `Infinity` or `1e400` in both consumers; invalid strings parsing to `NaN` fail the comparison and fall through to streamed reading.
    - if `request.body === null`, fail `errors.unreadable()`.
    - read chunks up to `limit`; on chunk overflow drain with deadline, cancel and fail `errors.tooLarge()` on timeout, otherwise release lock and fail `errors.tooLarge()`.
    - stream read errors map to `errors.unreadable`; drain read errors map to `errors.tooLarge` (matching current behavior); concatenate chunks into `new Uint8Array(total)` and return it.
- `apps/web/app/lib/request-body.ts`: keep all exported constants, error class, `readCappedBytes`, `readCappedFormData`, `requireFormData` signatures. Remove local drain/readChunks helpers and unused `Duration`/`Option` imports. Implement `readCappedBytes` by delegating to `readCappedRequestBody` with factories returning `new RequestBodyError({ message: "Request body is too large", reason: "too-large" })` and `new RequestBodyError({ message: "Request body could not be read", reason: "unreadable" })`.
- `apps/web/app/features/tracker-sync/envelope.ts`: keep all exported schemas, errors, `decodeEnvelope`, `decodeDeckHint`, `MAX_BODY_BYTES`, `MAX_BODY_DRAIN_MS`, `readCappedBody` signatures. Remove local drain/readChunks helpers and unused `Duration`/`Option` imports. Implement `readCappedBody` by delegating to `readCappedRequestBody` with `tooLarge: () => new PayloadTooLargeError({ limit })` and `unreadable: () => new EnvelopeError({ message: "Request body could not be read", reason: "not-json" })`, then `new TextDecoder().decode(bytes)`.
- Add `apps/web/app/lib/capped-stream.test.ts` with Test case 14. Add the non-finite and invalid `Content-Length` cases to `request-body.test.ts` and `envelope.test.ts` as listed in Test case 15; keep all other existing cases unchanged.

## Data and interface shapes

- `slugify(value: string, options?: { apostrophes?: "separate" | "strip" }): string`, default `"separate"`.
  - `slugify("Cynthia's Garchomp")` -> `"cynthia-s-garchomp"`.
  - `slugify("Cynthia’s Garchomp")` -> `"cynthia-s-garchomp"`.
  - `slugify("Boss's Orders", { apostrophes: "strip" })` -> `"bosss-orders"`.
  - `slugify("team rocket's mewtwo deck", { apostrophes: "strip" })` -> `"team-rockets-mewtwo-deck"`.
- `toRecord(value: unknown): Record<string, unknown>`; `toRecordOrNull(value: unknown): Record<string, unknown> | null`; `toRecordFromJson(value: unknown): Record<string, unknown> | null`; the record predicate stays internal to `record.ts`.
- Arrays, primitives, null, and undefined are never records. `toRecordFromJson` returns the same record semantics for objects and parsed JSON objects, and `null` for JSON arrays, JSON primitives, `"null"`, malformed JSON, and non-record inputs.
- `CappedStreamErrors<E>`, `readCappedRequestBody` generic error type `E`; no public request/response shape or limit changes.
- Firestore service uses the single db package `@pokedojo/FirestoreClient` tag with `{ db: Firestore }`; no new tags.

## Test cases

1. **Slugify separate policy** in `packages/logic/src/slugify.test.ts`:
   - `slugify("Cynthia's Garchomp")` equals `"cynthia-s-garchomp"`.
   - `slugify("Cynthia’s Garchomp")` equals `"cynthia-s-garchomp"`.
   - `slugify("Farfetch'd")` equals `"farfetch-d"`.
   - `slugify("A  B")` equals `"a-b"`.
2. **Slugify strip policy** in same test:
   - `slugify("Boss's Orders", { apostrophes: "strip" })` equals `"bosss-orders"`.
   - `slugify("Boss’d", { apostrophes: "strip" })` equals `"bossd"`.
   - `slugify("Iono'd", { apostrophes: "strip" })` equals `"ionod"`.
   - `slugify("team rocket's mewtwo deck", { apostrophes: "strip" })` equals `"team-rockets-mewtwo-deck"`.
   - `slugify("Farfetch'd", { apostrophes: "strip" })` equals `"farfetchd"`.
3. **Slugify unicode and edge cases** in same test:
   - `slugify("Pokémon — Dragon’s Den!")` equals `"pok-mon-dragon-s-den"`.
   - `slugify("")` equals `""`; `slugify(" --!!-- ")` equals `""`; `slugify("--Hello, World!!--")` equals `"hello-world"`.
   - Both straight and curly apostrophes produce identical output under both policies.
4. **Glossary stored key preservation** in `apps/ingest/src/transform/glossary-refiner/__tests__/aggregate-terms.test.ts`: existing `Boss’d`/`Iono'd` test still yields `["bossd", "ionod"]`; add a term `"team rocket's mewtwo deck"` yields id `"team-rockets-mewtwo-deck"`. Fails before: local slugify strips apostrophes without an explicit policy? It already strips for glossary; this asserts the moved helper preserves the exact stored key. Also `packages/logic/src/glossary-hygiene.test.ts` (from #624) keeps passing.
5. **toRecord accepts objects as copies** in `packages/logic/src/record.test.ts`: `const input = { a: 1 }; const result = toRecord(input); expect(result).toEqual({ a: 1 }); expect(result).not.toBe(input);`.
6. **toRecord rejects non-records** in same test: `toRecord(null)`, `toRecord(undefined)`, `toRecord(1)`, `toRecord("x")`, `toRecord([1, 2])` all equal `{}`; `toRecordOrNull` of the same values all equal `null`; `toRecordOrNull({ a: 1 })` equals `{ a: 1 }`.
7. **toRecordFromJson parses JSON objects** in same test: `toRecordFromJson('{"a":1,"b":{"c":2}}')` equals `{ a: 1, b: { c: 2 } }`; `toRecordFromJson({ a: 1 })` equals `{ a: 1 }`.
8. **toRecordFromJson rejects arrays, primitives, malformed, nullish** in same test: `toRecordFromJson("[1,2]")`, `toRecordFromJson([1, 2])`, `toRecordFromJson('"hello"')`, `toRecordFromJson("42")`, `toRecordFromJson("null")`, `toRecordFromJson("{bad")`, `toRecordFromJson(null)`, `toRecordFromJson(undefined)` all equal `null`.
9. **Glossary extraction metadata paths** in `apps/ingest/src/transform/glossary-refiner/__tests__/extract-text.test.ts`: existing tests pass; add cases where `extractTextFromItem({ content_type: "post", metadata: null, title: "" })`, metadata `[]`, and metadata `"{bad"` all return `undefined`, while `JSON.stringify({ selftext: "Prize mapping is key" })` still returns `"Prize mapping is key"`.
10. **Call-site consumers keep behavior** by existing suites: `packages/logic/src/decklist/migration.test.ts`, `packages/db/src/queries/card-function-classifier-firestore.test.ts` (or classifier tests), `apps/ingest/src/bigquery/schema.test.ts`, and ingest YouTube/editions tests pass after switching to shared helpers; add no behavior changes beyond array/non-record fallback paths covered above.
11. **All slug local definitions removed** verified by source scan in Verification commands; no local `slugify` remains under `apps/ingest/src` and no local `toRecord` remains outside `packages/logic/src/record.ts`.
12. **Edition store uses db client shape** in `apps/ingest/src/editions/__tests__/store.test.ts`: provide `EditionStoreLive` with `Layer.succeed(FirestoreClient, { db: mockDb })` using `FirestoreClient` from `@pokedojo/db`; call `saveEdition` with a minimal valid edition and assert `mockDb.collection("newsletter_editions").doc("2026-06-02").set` receives the edition and `doc("2026-06-02").collection("runs").doc(runId).set` receives the versioned copy. Fails before: local tag shape expects `instance`, not `db`.
13. **Firestore one-tag and one-shape checks** via source greps in Verification commands; existing `creator-history.test.ts`, `curate-newsletter.test.ts`, newsletter transform tests, and mock-based ingest tests pass.
14. **Shared capped stream reader** in `apps/web/app/lib/capped-stream.test.ts`:
    - `readCappedRequestBody` reads stream chunks `["ab", "cd"]` under limit 4 and returns bytes decoding to `"abcd"`.
    - With a null body and no declared length, it fails with the `unreadable` factory error; with a declared `Content-Length` above the limit, it fails with the `tooLarge` factory error even when the body is null.
    - Streamed overflow over the cap drains and fails with the `tooLarge` factory error while leaving the stream unlocked and not cancelled.
    - Declared overflow with an open stream and a 20 ms deadline cancels the stream and fails with the `tooLarge` factory error.
    - A stream read error before completion fails with the `unreadable` factory error.
    - Existing `request-body.test.ts` and `envelope.test.ts` cases pass unchanged except for the newly added non-finite/invalid Content-Length cases in Test case 15, including declared overflow, chunked overflow, lock release, timeout cancel, read errors, missing-body mapping, byte counting, and UTF-8 decoding.
15. **Content-Length policy** in `apps/web/app/lib/request-body.test.ts` and `apps/web/app/features/tracker-sync/envelope.test.ts`:
    - In `request-body.test.ts`, call `readCappedBytes(source("tiny", { "content-length": "Infinity" }), MAX_REQUEST_BODY_BYTES)` and expect `Left` with `RequestBodyError` reason `too-large` after the body is drained; call `readCappedBytes(source("tiny", { "content-length": "abc" }), MAX_REQUEST_BODY_BYTES)` and expect `Right` bytes decoding to `"tiny"`.
    - In `envelope.test.ts`, call `readCappedBody(source("tiny", { "content-length": "Infinity" }), MAX_BODY_BYTES)` and expect `Left` with `PayloadTooLargeError` and `limit: MAX_BODY_BYTES` after the body is drained; call `readCappedBody(source("tiny", { "content-length": "abc" }), MAX_BODY_BYTES)` and expect `Right` `"tiny"`.

## Verification commands

Run from the ticket worktree after rebasing on main with #624 landed:

- `grep -rnE "function slugify|const slugify" apps packages scripts --include='*.ts' --include='*.tsx' | grep -v "packages/logic/src/slugify.ts"` -> no output, exit 1.
- `grep -rnE "function toRecord|const toRecord" apps packages scripts --include='*.ts' --include='*.tsx' | grep -v "packages/logic/src/record.ts"` -> no output, exit 1.
- `grep -rn "drainChunks\|readChunks" apps/web/app --include='*.ts'` -> hits only in `apps/web/app/lib/capped-stream.ts`.
- `grep -rn "firestore-client.js" apps/ingest/src` -> no output, exit 1.
- `grep -rn "@pokedojo/FirestoreClient" apps packages scripts --include='*.ts' | grep -v node_modules` -> exactly one hit at `packages/db/src/firestore-client.ts:11`.
- `grep -rnE "client\.instance|instance:\s*new Firestore" apps/ingest/src/editions apps/ingest/src/curate-newsletter.ts apps/ingest/src/transform/newsletter --include='*.ts'` -> no output, exit 1.
- `pnpm --filter @pokedojo/logic test`
- `pnpm --filter @pokedojo/logic typecheck`
- `pnpm --filter @pokedojo/db test`
- `pnpm --filter @pokedojo/db typecheck`
- `pnpm --filter @pokedojo/ingest test -- transform/glossary-refiner editions transform/newsletter curate-newsletter bigquery/schema`
- `pnpm --filter @pokedojo/ingest test`
- `pnpm --filter @pokedojo/ingest typecheck`
- `pnpm --filter web test -- app/lib/request-body.test.ts app/lib/capped-stream.test.ts app/features/tracker-sync/envelope.test.ts`
- `pnpm --filter web test`
- `pnpm --filter web typecheck`
- `pnpm lint`
- `pnpm typecheck`
- `pnpm test`
- `git diff --check` -> no output.

Expected: all commands pass, no local helper definitions remain, the Firestore tag grep has one hit, and all existing plus new tests are green.

## Docs and generated updates

- JSDoc on `slugify`, `SlugifyOptions`, `SlugifyApostrophePolicy`, `isRecord`, `toRecord`, `toRecordOrNull`, and `toRecordFromJson`.
- No other docs, generated files, migrations, or backfills.
- Release/follow-up report must record the next ingest transform run check confirming no stored-slug mismatches for apostrophe-containing archetype_profiles, matchup_baselines, and glossary terms.

## Rollback and stop points

- Revert each slice independently: slugify migration, record migration, Firestore client migration, and capped reader extraction.
- Stop and return to planning if any consumer relies on arrays becoming records, any stored key differs for the documented examples, `FirestoreClientLive` changes curate target configuration, malformed JSON handling breaks an existing expectation, or timeout/cancel/lock behavior changes in request-body or envelope tests.
- Do not add a migration/backfill or a second slug policy without a plan change.

## Open gaps

None. The ordering dependency is recorded in `docs/plans/2027-01-01-package-boundaries.md` (Risks and Slice 2), named in the Source section, and must be re-checked when rebasing after #624 lands.
