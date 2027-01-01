---
title: Extract shared helpers and remove duplicate Firestore client and capped reader
status: active
date: 2027-01-01
Supersedes: docs/specs/2027-01-01-shared-helpers.md
---

# Extract shared helpers and remove duplicate Firestore client and capped reader

## Source

- Ticket: https://github.com/cdierkens/pokedojo/issues/625
- Plan: `docs/plans/2027-01-01-shared-helpers.md`
- Review: `docs/reports/review-change-625-round-1.report.json` (partial/revise, findings F1 through F5 accepted as fixes).
- Glossary and ADRs: no glossary terms or ADRs added. The explicit slug apostrophe policy is documented in `slugify` JSDoc and tests.
- Review-fix scope: all F1 through F5 findings stay inside the approved plan behavior and scope. F1 extends the same record-helper migration to the three remaining `toResultRecord` copies named by the ticket done criterion "all duplicate definitions are deleted or delegate to shared helpers"; F2 and F3 strengthen tests for the spec's existing call paths and drain behavior; F4 restores the plan's no-change-to-live-initialization behavior for curate; F5 adds the JSDoc required by the original spec.
- Explicit mechanism supersession for curate (F4): this revision supersedes the original spec and plan Slice 3 curate mechanism that said to replace curate's local layer with imported `FirestoreClientLive`. That mechanism was justified in the plan by an incorrect claim that `FirestoreClientLive` keeps the same default project/database configuration; in practice `getDb()` pins `pokemon-496719` when `GOOGLE_CLOUD_PROJECT` is unset while the old `new Firestore()` resolved from ADC/environment. This revision therefore keeps curate on a local layer that provides the canonical `@pokedojo/db` `FirestoreClient` tag with `{ db: new Firestore() }`. This preserves the ticket outcome (one Firestore service tag and `{ db }` shape from `@pokedojo/db`) and the plan's non-goal "No change to Firestore live initialization or credentials behavior"; no product behavior, stored data, or scope changes.

## Inherited requirements

All original spec sections in `docs/specs/2027-01-01-shared-helpers.md` remain required and unchanged, except for the F4 curate mechanism supersession above and the additions and test updates below. That includes slugify policies and all eight ingest migrations, `normalizeGlossaryKey`, record helpers and all ten original `toRecord` migrations, single `@pokedojo/db` `FirestoreClient` across ingest including editions, shared capped stream reader wrappers and error mapping, data shapes, test cases 1 through 13, docs updates, rollback/stop points, and existing verification commands.

## Change summary

Apply the five review round 1 fixes on top of the original spec implementation: migrate the three remaining web route `toResultRecord` helpers to shared `toRecord`; add BigQuery schema tests for JSON-string and malformed metadata; strengthen streamed-overflow and non-finite Content-Length tests to prove bodies are drained and cover streamed-overflow timeout cancel; preserve curate's implicit Firestore SDK project resolution with a canonical `FirestoreClient` layer using `{ db: new Firestore() }`; and add the missing JSDoc on `SlugifyApostrophePolicy` and `SlugifyOptions`.

## Code touchpoints

### 1. Duplicate web route record helpers (F1)

- `apps/web/app/routes/gyms.$gymSlug.$scenarioSlug.tsx`: add `import { toRecord } from '@pokedojo/logic';` (this route currently has no `@pokedojo/logic` import); replace `const result = toResultRecord(fetcher.data);` with `const result = toRecord(fetcher.data);`; delete local `toResultRecord` at lines 218-222.
- `apps/web/app/routes/dojo.$beltSlug.$kataSlug.tsx`: add `toRecord` to the existing `import { computeProgressUpdate } from '@pokedojo/logic';`; replace `toResultRecord(fetcher.data)` with `toRecord(fetcher.data)`; delete local `toResultRecord` at lines 208-212.
- `apps/web/app/routes/dojo.$beltSlug.gym-leader.tsx`: add `toRecord` to the existing `import { computeGymLeaderProgressUpdate } from '@pokedojo/logic';`; replace `toResultRecord(fetcher.data)` with `toRecord(fetcher.data)`; delete local `toResultRecord` at lines 145-149.
- Shared `toRecord` returns `{}` for arrays where the local helper returned index-keyed entries; no current route caller passes an array (`fetcher.data` is an action result record or undefined), so behavior is preserved for current callers.

### 2. BigQuery schema metadata tests (F2)

- `apps/ingest/src/bigquery/schema.test.ts`: add tests under `toNewsletterItem` for JSON-string metadata parsing and malformed/array metadata fallback using existing `makeRow`.
- No production code change; `apps/ingest/src/bigquery/schema.ts:125` already calls `toRecordFromJson(row.metadata) ?? {}`.

### 3. Capped stream drain and non-finite Content-Length tests (F3)

- `apps/web/app/lib/capped-stream.test.ts`:
  - Update the streamed-overflow test to use a deterministic pull-counting stream created with `new CountQueuingStrategy({ highWaterMark: 0 })`. Pulls: 1 enqueues `"x".repeat(10)`, 2 enqueues `"tail"`, 3 closes; cancel sets `cancelled = true`. Run with limit 5 and assert `Left too-large`, `pulls === 3`, `cancelled === false`, `body.locked === false`.
  - Add a streamed-overflow timeout test with the same high-water-mark-0 stream pattern: pull 1 enqueues `"x".repeat(10)`; later pulls return a never-resolving promise; run with limit 5 and deadline 20 ms; assert `Left too-large` and `cancelled === true`.
  - Keep the existing success, null body, declared overflow, timeout, and read-error cases.
- `apps/web/app/lib/request-body.test.ts` and `apps/web/app/features/tracker-sync/envelope.test.ts`:
  - Update the `content-length: "Infinity"` assertions to use a high-water-mark-0 counting stream whose pulls enqueue `"ti"`, then `"ny"`, then close; assert the existing Left too-large error shape, `pulls === 3`, and `body.locked === false`.
  - Keep the `content-length: "abc"` Right cases and all other existing cases unchanged.

### 4. Curate Firestore project resolution (F4)

- `apps/ingest/src/curate-newsletter.ts`:
  - Remove `import { FirestoreClientLive } from "@pokedojo/db";`.
  - Add `import { Firestore } from "@google-cloud/firestore";`, `import { FirestoreClient } from "@pokedojo/db";`, and add `Layer` back to the `effect` import.
  - Add `export const CurateFirestoreLive = Layer.succeed(FirestoreClient, { db: new Firestore() });` near the runnable pipeline.
  - Provide `CurateFirestoreLive` instead of `FirestoreClientLive` in the runnable pipeline.
  - Keep `new Firestore()` with no explicit project/database so the SDK resolves project from ADC/environment as before; do not pin `pokemon-496719` or otherwise change BigQuery behavior.
- `apps/ingest/src/curate-newsletter.test.ts`: import `CurateFirestoreLive` from `./curate-newsletter.js` and `FirestoreClient` from `@pokedojo/db`. Add a `vi.hoisted` recorder and `vi.mock("@google-cloud/firestore", ...)` factory that wraps the actual `Firestore` constructor in a subclass recording each construction's `args` and `instance`. Add a test that provides `CurateFirestoreLive` to `Effect.gen(function* () { return yield* FirestoreClient; })`, reads `client.db`, finds the recorded construction whose `instance === client.db`, and asserts that construction received zero arguments (`args.length === 0`), proving implicit SDK project resolution rather than a pinned `new Firestore({ projectId })`. This fails before the fix because the layer export is missing and the old import used the `getDb()`-backed singleton whose construction receives explicit options.

### 5. Slugify JSDoc (F5)

- `packages/logic/src/slugify.ts`: add JSDoc above `SlugifyApostrophePolicy` and `SlugifyOptions` documenting `"separate"` vs `"strip"`, the default, and the stored-key rationale for each policy. Keep the existing `slugify` JSDoc.

## Data and interface shapes

- No persisted data, request/response, or stored slug changes.
- `CurateFirestoreLive` is a new exported `Layer` value in `apps/ingest/src/curate-newsletter.ts` providing the canonical `@pokedojo/FirestoreClient` tag with `{ db: Firestore }`, where the Firestore instance is constructed with `new Firestore()` and implicit SDK project resolution.
- Shared `toRecord` semantics are unchanged; route callers now use `{}` for non-record action results.

## Test cases

1. **Inherited slugify, record, glossary, migration, and Firestore tests** from original spec test cases 1 through 13 remain required and unchanged.
2. **Shared capped stream reader (updated case 14)** in `apps/web/app/lib/capped-stream.test.ts`:
   - `readCappedRequestBody` reads `["ab", "cd"]` under limit 4 as before; null body fails unreadable; declared overflow with null body fails too-large; read error fails unreadable.
   - Streamed overflow test uses high-water-mark-0 pull stream described above and asserts `pulls === 3`, `cancelled === false`, `body.locked === false`, Left too-large. Fails before if overflow path skips drain (pulls would be 1).
   - Streamed-overflow timeout uses open high-water-mark-0 stream with never-resolving later pulls and 20 ms deadline and asserts Left too-large and `cancelled === true`. Fails if overflow path does not drain with deadline/cancel.
3. **Content-Length policy (updated case 15)** in `request-body.test.ts` and `envelope.test.ts`:
   - `content-length: "Infinity"` with high-water-mark-0 chunks `["ti","ny"]` returns Left `RequestBodyError` reason `too-large` / Left `PayloadTooLargeError` limit `MAX_BODY_BYTES`, with `pulls === 3` and `body.locked === false`, proving the body was drained before failure. Fails before current request-body helper (returns Right) and fails if drain is skipped (pulls would be 1).
   - `content-length: "abc"` returns Right bytes/text `"tiny"`.
4. **Web route record helper migration (new case 16)** in existing web tests and source scan:
   - Existing `apps/web/app/features/dojo/progress-routes.test.ts` and full web suite pass after replacing the helpers.
   - Source scan `grep -rn "toResultRecord" apps packages scripts --include='*.ts' --include='*.tsx'` returns no output, exit 1. Fails before because three route files define it.
5. **BigQuery JSON metadata parsing (new case 17)** in `apps/ingest/src/bigquery/schema.test.ts`:
   - `toNewsletterItem(makeRow({ metadata: JSON.stringify({ canonicalUrl: "https://example.com/canonical", channel_name: "Test Channel", summary: "String metadata summary" }) }))` returns `url: "https://example.com/canonical"`, `creatorName: "Test Channel"`, `summary: "String metadata summary"`. Fails before if `toRecordFromJson` is replaced with `toRecord` because metadata string is dropped.
   - `toNewsletterItem(makeRow({ metadata: "{bad", title: "Fallback Title" }))` and `metadata: "[1,2]"` do not throw, return `summary: "Fallback Title"`, `creatorName: undefined`, and the constructed Reddit URL for `makeRow`'s source/source_item_id. Fails before unguarded JSON.parse or array-accepting coercion.
6. **Curate Firestore layer (new case 18)** in `apps/ingest/src/curate-newsletter.test.ts`: with the `vi.hoisted` recorder and `vi.mock("@google-cloud/firestore")` wrapper subclassing the actual `Firestore` to record constructor `args` and `instance`, providing `CurateFirestoreLive` yields a canonical `FirestoreClient`; find the recorded construction matching `client.db` and assert its `args.length === 0`, proving `new Firestore()` implicit project resolution and not `new Firestore({ projectId })` or the `getDb()` singleton. Fails before the fix because the layer export is missing and the old layer used the `getDb()` singleton. Source scans additionally assert `grep -n "FirestoreClientLive" apps/ingest/src/curate-newsletter.ts` returns no output, exit 1; `grep -n "new Firestore()" apps/ingest/src/curate-newsletter.ts` returns one hit; and `grep -n "Effect.provide(CurateFirestoreLive)" apps/ingest/src/curate-newsletter.ts` returns one hit proving runnable wiring.
7. **Slugify JSDoc (new case 19)**: inspect `packages/logic/src/slugify.ts` and confirm JSDoc blocks directly precede `SlugifyApostrophePolicy`, `SlugifyOptions`, and `slugify`, documenting both policies and stored-key rationale.

## Verification commands

Run from the ticket worktree at the implementation head:

- `grep -rnE "function slugify|const slugify" apps packages scripts --include='*.ts' --include='*.tsx' | grep -v "packages/logic/src/slugify.ts"` -> no output, exit 1.
- `grep -rnE "function toRecord|const toRecord" apps packages scripts --include='*.ts' --include='*.tsx' | grep -v "packages/logic/src/record.ts"` -> no output, exit 1.
- `grep -rn "toResultRecord" apps packages scripts --include='*.ts' --include='*.tsx'` -> no output, exit 1.
- `grep -rn "drainChunks\|readChunks" apps/web/app --include='*.ts'` -> hits only in `apps/web/app/lib/capped-stream.ts`.
- `grep -rn "firestore-client.js" apps/ingest/src` -> no output, exit 1.
- `grep -rn "@pokedojo/FirestoreClient" apps packages scripts --include='*.ts' | grep -v node_modules` -> exactly one hit at `packages/db/src/firestore-client.ts:11`.
- `grep -rnE "client\.instance|instance:\s*new Firestore" apps/ingest/src/editions apps/ingest/src/curate-newsletter.ts apps/ingest/src/transform/newsletter --include='*.ts'` -> no output, exit 1.
- `grep -n "FirestoreClientLive" apps/ingest/src/curate-newsletter.ts` -> no output, exit 1.
- `grep -n "new Firestore()" apps/ingest/src/curate-newsletter.ts` -> one hit at the `CurateFirestoreLive` layer.
- `grep -n "Effect.provide(CurateFirestoreLive)" apps/ingest/src/curate-newsletter.ts` -> one hit in the runnable pipeline.
- `pnpm --filter @pokedojo/logic test`
- `pnpm --filter @pokedojo/logic typecheck`
- `pnpm --filter @pokedojo/db test`
- `pnpm --filter @pokedojo/db typecheck`
- `pnpm --filter @pokedojo/ingest test -- transform/glossary-refiner editions transform/newsletter curate-newsletter bigquery/schema`
- `pnpm --filter @pokedojo/ingest test`
- `pnpm --filter @pokedojo/ingest typecheck`
- `pnpm --filter web test -- app/lib/request-body.test.ts app/lib/capped-stream.test.ts app/features/tracker-sync/envelope.test.ts app/features/dojo/progress-routes.test.ts`
- `pnpm --filter web test`
- `pnpm --filter web typecheck`
- `pnpm lint`
- `pnpm typecheck`
- `pnpm test`
- `git diff --check` -> no output.

Expected: all commands pass; no local slugify/toRecord/toResultRecord definitions remain; capped stream helper is the only drain/readChunks implementation; one Firestore tag declaration remains; curate uses the canonical tag with an implicit `new Firestore()` layer; JSDoc exists on both slugify types.

## Docs and generated updates

- JSDoc on `SlugifyApostrophePolicy` and `SlugifyOptions` in `packages/logic/src/slugify.ts` (F5).
- No other docs, generated files, migrations, or backfills.
- Release/follow-up report must still record the next ingest transform run check confirming no stored-slug mismatches for apostrophe-containing archetype_profiles, matchup_baselines, and glossary terms.

## Rollback and stop points

- Revert F1 route helper edits independently if route behavior changes; `toRecord` array rejection does not affect current action result callers.
- Revert F4 curate layer change independently if the SDK fails to resolve credentials/project in the runner; do not replace implicit resolution with a hardcoded project without a plan change.
- Stop and return to planning if any F1 through F5 fix changes persisted data, request limits/error payloads beyond the original spec, stored slug keys, or changes Firestore target away from old `new Firestore()` implicit resolution.
- Do not add a migration/backfill or a second slug policy without a plan change.

## Open gaps

None. All five findings map to existing approved plan behavior and this spec revision; no new product or scope decision is introduced.
