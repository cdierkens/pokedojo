---
title: Extract shared helpers and remove duplicate Firestore client and capped reader
status: active
date: 2027-01-01
---

# Extract shared helpers and remove duplicate Firestore client and capped reader

## Ticket

- Ticket: https://github.com/cdierkens/pokedojo/issues/625
- Worktree branch: `refactor/625-shared-helpers`
- Worktree path: `.worktrees/refactor-625-shared-helpers`
- Problem: `slugify` has eight local definitions across ingest with an apostrophe-handling split, `toRecord` has ten definitions with divergent array and JSON handling, `FirestoreClient` is declared three times with the same tag string in `packages/db`, `apps/ingest/src/firestore-client.ts`, and `apps/ingest/src/editions/store.ts` (with incompatible `{ instance }` shapes in editions), and the capped stream reader is duplicated between `request-body.ts` and `tracker-sync/envelope.ts`.
- Intended outcome: One tested shared `slugify` helper with an explicit apostrophe policy, one shared unknown-to-record helper set, one `FirestoreClient` service imported from `@pokedojo/db` across ingest including editions, and one capped stream reader shared by request-body and tracker-sync, without changing stored keys or request behavior.
- Done criteria: all duplicate definitions are deleted or delegate to shared helpers; tests cover apostrophes, unicode flags, arrays, JSON strings, and null/undefined objects; stored slug keys remain compatible; `pnpm lint`, `pnpm typecheck`, and `pnpm test` pass.

## Scope and non-goals

In scope:

- Add `slugify` to `@pokedojo/logic` with an explicit `apostrophes: "separate" | "strip"` policy, defaulting to `"separate"`. Replace the eight local definitions with imports. Keep glossary extraction and glossary key normalization on `"strip"` to preserve their stored IDs.
- Add `toRecord`, `toRecordOrNull`, and `toRecordFromJson` to `@pokedojo/logic`. Replace the ten local `toRecord` definitions across web, ingest, logic, and db. Preserve each call site's missing-value behavior by selecting the matching helper.
- Delete `apps/ingest/src/firestore-client.ts`, remove the local tag in `apps/ingest/src/editions/store.ts`, and import `FirestoreClient` / `FirestoreClientLive` from `@pokedojo/db` in all ingest code, the editions store and creator history, newsletter write wiring, curate entrypoint, tests, and the mock.
- Extract the shared capped stream reader used by `apps/web/app/lib/request-body.ts` and `apps/web/app/features/tracker-sync/envelope.ts`, preserving both public error types and messages.
- Add unit tests for shared helpers and keep/update the existing request-body and envelope tests.

Non-goals:

- No changes to stored slug keys, no migration or backfill, no new glossary terms.
- No change to request body limits, drain deadlines, 413/400 route responses, or tracker-sync error payloads.
- No new package, no dependency upgrades, no package-boundary lint work from #624.
- No consolidation of unrelated normalization helpers such as `normalizeCardSearchText`, which has different Unicode and whitespace rules.
- No change to Firestore live initialization or credentials behavior.

## Behavior and systems model

Actors and triggers:

- Ingest transforms call `slugify` on archetype names, opponent archetypes, glossary terms, and source tags. `packages/logic` is already a dependency of ingest, web, db, and logic itself, so imports resolve through `@pokedojo/logic`.
- Web components, ingest metadata readers, and db query decoders call `toRecord`; `decklist/migration.ts` calls `toRecordOrNull`; BigQuery metadata and glossary text extraction call `toRecordFromJson`.
- Ingest services, editions storage, creator history, and the curate entrypoint obtain the canonical `FirestoreClient` from `@pokedojo/db` with the `{ db }` shape and `FirestoreClientLive` layer. The service tag string stays `@pokedojo/FirestoreClient`; no `Context.GenericTag("@pokedojo/FirestoreClient")` declaration remains outside `packages/db`.
- Web request paths call `readCappedBytes` (form actions) or `readCappedBody` (tracker-sync). Both delegate the declared-length check, streamed chunk reading, overflow drain, deadline cancel, and lock release to the shared helper, then map a low-level outcome to their existing domain errors.
- `tsx`, Vitest, and TypeScript resolve the shared logic exports from `packages/logic/src/index.ts`.

Failure and recovery paths:

- `slugify` returns an empty string for empty or punctuation-only input. For `apostrophes: "separate"`, `Cynthia's Garchomp` becomes `cynthia-s-garchomp`; for `"strip"`, `team rocket's mewtwo deck` becomes `team-rockets-mewtwo-deck`.
- `toRecord` returns `{}` for null, undefined, primitives, and arrays; object inputs return a shallow copy with own enumerable entries. `toRecordOrNull` returns `null` for those same non-record inputs. `toRecordFromJson` accepts an object or JSON string and returns `null` for arrays, primitives, invalid JSON, null, and undefined.
- The capped reader maps declared overflow, streamed overflow, and drain timeout/failure to the caller's too-large error; stream read failure and a missing body map to the caller's unreadable error. On timeout it cancels the stream; on other overflow paths it releases the lock as today.
- Deleting the duplicate Firestore client removes the risk of two `Context.GenericTag` instances with the same key but different layer wiring. All ingest layers and mocks use the db package export.

## Approach and tradeoffs

Chosen approach: put pure shared helpers in `@pokedojo/logic`, reuse `@pokedojo/db` for the Firestore client, and put the web-only stream reader in `apps/web/app/lib` with both consumers calling it.

Why it fits:

- `packages/logic` is already the shared pure package depended on by web, ingest, and db, and it forbids side effects. `slugify` and record coercion are pure and fit there without new package wiring.
- Production Firestore read-only inspection shows both slug policies are already stored: `archetype_profiles` has `cynthia-s-garchomp`, `n-s-zoroark`, and 13 other `-s-` IDs, and `matchup_baselines` has left-side keys such as `n-s-zoroark__...`. The glossary collection has `team-rockets-mewtwo-deck`, created from the stripped-apostrophe policy. An explicit option preserves both sets of stored keys without a migration.
- `toRecordFromJson` uses `Schema.decodeUnknownOption(Schema.parseJson(Schema.Unknown))` and returns `null` on malformed JSON instead of throwing, matching the existing intent of the BigQuery `safeJsonParse` comment and removing the last unguarded metadata parse in glossary text extraction.
- `@pokedojo/db` already exports the canonical `FirestoreClient` and `FirestoreClientLive`; `apps/ingest/src/firestore-client.ts` is a near-copy of the db `{ db }` layer, and `apps/ingest/src/editions/store.ts` defines the same tag key with `{ instance }`. Migrating editions to `{ db }` collapses all three declarations to one canonical tag and shape.
- `curate-newsletter.ts` currently constructs `new Firestore()` directly in a local layer; switching it to `FirestoreClientLive` uses the shared lazy `getDb()` with the same default database/project configuration (`FIRESTORE_DATABASE_ID` default `(default)`, `GOOGLE_CLOUD_PROJECT` default `pokemon-496719`).
- The shared stream reader takes error factories, so request-body keeps `RequestBodyError` reasons and tracker-sync keeps `EnvelopeError` / `PayloadTooLargeError` shapes without duplicating the stream state machine.

Tradeoffs and risks:

- Keeping two explicit slug policies instead of one global policy avoids a stored-key migration, but callers must choose intentionally. The option is required to be explicit at glossary call sites and covered by tests for both modes.
- `toRecordFromJson` now returns `null`/`{}` on malformed JSON rather than throwing in `schema.ts`; this is a failure-path improvement for malformed metadata. Existing valid JSON and object inputs behave the same. Tests cover malformed JSON as well.
- The shared capped reader must preserve subtle timeout/cancel/lock behavior tested in both existing suites. The implementation moves the identical logic and keeps domain error mapping in wrappers; stop if either test suite changes behavior unexpectedly.
- `packages/logic` adding helper modules increases its public API surface slightly. Only pure methods used by multiple workspaces are exported.

## Decisions

- **Preserve stored slug keys with an explicit `apostrophes` option** (agent; routine, reversible code, avoids data migration): default `"separate"` matches existing archetype/matchup keys and seven local definitions; glossary aggregation and `normalizeGlossaryKey` use `"strip"` to preserve existing glossary IDs such as `team-rockets-mewtwo-deck` and retired-term matching. Both policies are documented and tested.
- **Place shared helpers in `@pokedojo/logic`** (agent; reversible): no new package or dependency edge; web, ingest, db, and logic already depend on it.
- **Use a three-function record helper set** (agent; reversible): `toRecord` (`{}` fallback), `toRecordOrNull` (`null` fallback), and `toRecordFromJson` (parses JSON strings, `null` on invalid/non-record). Arrays are never treated as records.
- **Keep the shared capped reader in `apps/web/app/lib`** (agent; reversible): both consumers are in apps/web; request-body exports stay stable and just delegate.
- **Delete all three duplicate Firestore tag declarations and import from `@pokedojo/db`** (required by ticket): remove `apps/ingest/src/firestore-client.ts` and the local editions tag, migrate editions consumers to `{ db }`, and use `FirestoreClientLive` in curate. The canonical tag key remains `@pokedojo/FirestoreClient` with one `{ db }` shape.

## Rejected alternatives

- **Unify every slug on apostrophe stripping.** Would change 15 `archetype_profiles` IDs and many `matchup_baselines` keys that currently use `-s-`, requiring a broad migration and risking transform mismatches.
- **Unify every slug on apostrophe separation.** Would change `team-rockets-mewtwo-deck` and other glossary IDs on the next refiner run, creating duplicate terms unless backfilled.
- **Keep local slug helpers and add only tests.** Leaves the apostrophe divergence and eight maintenance points in place; the ticket asks for one shared helper.
- **Move helpers into `@pokedojo/types`.** Types is schema/type definitions; record coercion and slugging are behavior, not shared types. Logic is the existing pure behavior package.
- **Use `JSON.parse` with a try/catch in the record helper.** Repo lint bans try/catch; Effect Schema's `decodeUnknownOption(parseJson)` matches existing repository patterns and returns an explicit option.
- **Keep a generic stream helper with no domain errors and filter at wrappers.** Either wrapper would still duplicate overflow/timeout error mapping; passing error factories keeps one state machine and exact public errors.
- **Change request-body to throw `PayloadTooLargeError`.** Would break existing route tests and response mapping; error types stay per consumer.

## Repo facts

- `slugify` definitions: `apps/ingest/src/pokemon-com/rules-parser.ts:162`, `sources/limitless-matchup-source.ts:266`, `sources/youtube-vod-source.ts:160`, `sources/youtube-creators-source.ts:59`, `sources/youtube-community-source.ts:108`, `transform/archetype-profiler/sink.ts:76`, `transform/glossary-refiner/aggregate-terms.ts:95`, and `transform/matchup-baseline/sink.ts:40`.
- Glossary aggregate terms and its test expect straight and curly apostrophes to be removed (`Boss’d` -> `bossd`, `Iono'd` -> `ionod`); `apps/ingest/src/context/glossary-hygiene.ts:56-62` has the same apostrophe-stripping key normalizer (`normalizeGlossaryKey`).
- Read-only Firestore production check on 2027-01-01: `archetype_profiles` has 119 docs including `cynthia-s-garchomp`, `erika-s-victreebel`, `n-s-zoroark`, and other `-s-` IDs; `matchup_baselines` has 1074 docs including `n-s-zoroark__...`; `glossary` has 66 docs including `team-rockets-mewtwo-deck` with confidence `extracted` and name `team rocket's mewtwo deck`.
- `toRecord` definitions: `apps/web/app/features/dojo/GymLeaderPlayer.tsx:219`, `features/decklist/getDecklistFenceText.ts:23`, `apps/ingest/src/editions/creator-history.ts:229`, `seed.ts:30`, `bigquery/schema.ts:296`, `youtube.ts:123`, `transform/glossary-refiner/extract-text.ts:47`, `transform/card-normalizer/pass-normalize.ts:295`, `packages/logic/src/decklist/migration.ts:77`, and `packages/db/src/queries/card-function-classifier-firestore.ts:282`.
- `apps/ingest/src/bigquery/schema.ts:281-302` parses JSON metadata strings and rejects arrays; `extract-text.ts:36-50` parses metadata strings and returns undefined for missing values; `packages/logic/src/decklist/migration.ts:77-83` returns null for non-objects.
- `packages/logic/package.json` already depends on `effect` and is consumed by `apps/web`, `apps/ingest`, and `packages/db`.
- Duplicate Firestore client declarations: `packages/db/src/firestore-client.ts:11-13` (`{ db }`), `apps/ingest/src/firestore-client.ts:13-24` (`{ db }` near-copy), and `apps/ingest/src/editions/store.ts:100-106` (`{ instance }`) all use the tag key `@pokedojo/FirestoreClient`. The ingest file has 9 source importers plus `firestore-client.mock.ts` (10 files); editions consumers are `editions/creator-history.ts:11,241`, `curate-newsletter.ts:27,193-195`, `transform/newsletter/pass-write.ts:16,99`, and `editions/__tests__/creator-history.test.ts:15,185`. `packages/db/src/index.ts:15-16` exports both the canonical service and live layer.
- Duplicate capped stream readers: `apps/web/app/lib/request-body.ts:15-79` (uses `RequestBodyError`) and `apps/web/app/features/tracker-sync/envelope.ts:86-156` (uses `EnvelopeError` and `PayloadTooLargeError`). Existing tests in `request-body.test.ts` and `envelope.test.ts` pin timeout, cancel, lock release, header overflow, stream overflow, null body, and text decoding behavior.
- Worktree baseline at `origin/main` `f942d41`: clean tree, synced to latest `main` before planning.

## Planning lenses

- **Lenses:** API (triggers: shared package exports for `slugify` and record helpers, stable error contracts for capped readers and Firestore service tag).
- **Reused pieces:** `packages/logic/src/index.ts` root exports and existing pure module layout; `scripts/lib/browser-context-scan.ts:57` and `apps/ingest/src/youtube/transcript-backfill.ts:36` Schema `decodeUnknownOption(parseJson(...))` pattern; `packages/db` `FirestoreClient` / `FirestoreClientLive` exports; existing `request-body.ts` / `envelope.ts` error classes and test suites.
- **Missing shared pieces:** `slugify` and record helper modules in `packages/logic/src`, plus `apps/web/app/lib` capped stream helper. All land with unit tests and explicit call-site migrations in their slices; no new package or migration script.

## Slices

### Slice 1: Shared slugify helper with explicit apostrophe policy

- **Value:** One tested apostrophe policy implementation removes eight divergent definitions without changing stored keys.
- **Scope:** New `packages/logic/src/slugify.ts` and `slugify.test.ts`; export from `packages/logic/src/index.ts`; migrate the eight ingest definitions; optionally have `normalizeGlossaryKey` delegate to `slugify(..., { apostrophes: "strip" })`; update aggregate-terms tests to cover both policies.
- **Behavior and failure paths:** Default `"separate"` preserves archetype/matchup IDs; `"strip"` preserves glossary IDs and retired-id normalization. Empty or punctuation-only strings return `""`; unicode letters outside a-z0-9 are replaced as separators consistently regardless of regex flags.
- **Acceptance criteria:** No local `slugify` definitions remain in apps/ingest; `slugify` tests cover straight and curly apostrophes under both policies, unicode/flag parity, punctuation, empty input, and repeated separators; aggregate-terms apostrophe test still passes; ingest tests pass.
- **Verification:** `pnpm --filter @pokedojo/logic test`; `pnpm --filter @pokedojo/ingest test`; targeted `pnpm --filter @pokedojo/ingest test -- transform/glossary-refiner`; `pnpm --filter @pokedojo/logic typecheck` and ingest typecheck.
- **Docs updates:** JSDoc on `slugify` documents both policies and stored-key rationale.
- **Depends on:** none.
- **Rollback or stop:** Revert slice; stop if any existing stored-key behavior would change for the default or strip policy.

### Slice 2: Shared unknown-to-record helper set

- **Value:** Object coercion is consistent across web, ingest, logic, and db, with arrays never treated as records and JSON metadata parsing explicit.
- **Scope:** New `packages/logic/src/record.ts` and `record.test.ts`; export from logic index; migrate all ten `toRecord` definitions and delete local copies; simplify `bigquery/schema.ts` and `glossary-refiner/extract-text.ts` to use `toRecordFromJson`.
- **Behavior and failure paths:** `toRecord` returns `{}` for null/undefined/primitives/arrays; `toRecordOrNull` returns `null`; `toRecordFromJson` parses JSON strings and returns `null` for malformed input, arrays, primitives, null, or undefined. Callers that expect no value use the nullable helper; callers that expect a record fallback use `toRecord`.
- **Acceptance criteria:** No local `toRecord` definitions remain in apps or packages; tests cover objects, arrays, JSON strings, malformed JSON, null, undefined, and primitives; migration, BigQuery schema, glossary extraction, classifier, and web feature tests pass.
- **Verification:** `pnpm --filter @pokedojo/logic test`; `pnpm --filter @pokedojo/db test`; `pnpm --filter @pokedojo/ingest test`; `pnpm --filter web test`; targeted tests for `bigquery/schema`, `extract-text`, `migration`, and classifier where present; typechecks.
- **Docs updates:** JSDoc on each helper documents return behavior and array rejection.
- **Depends on:** none. Can run after or alongside Slice 1; both touch `packages/logic/src/index.ts`, so land sequentially.
- **Rollback or stop:** Revert slice; stop if a call site relies on arrays producing index-keyed records or on malformed JSON throwing.

### Slice 3: Delete duplicate ingest Firestore clients and use the db service

- **Value:** One canonical `FirestoreClient` tag and `{ db }` shape serves ingest, editions, newsletter writing, curate, and tests.
- **Scope:** Delete `apps/ingest/src/firestore-client.ts`; update its 9 source importers and `firestore-client.mock.ts` to import `FirestoreClient` / `FirestoreClientLive` from `@pokedojo/db`; remove the local `FirestoreClient` interface/tag in `apps/ingest/src/editions/store.ts` and use `client.db`; update `apps/ingest/src/editions/creator-history.ts` to import the canonical tag and use `client.db`; update `apps/ingest/src/curate-newsletter.ts` to use `FirestoreClientLive` from `@pokedojo/db`; update `apps/ingest/src/transform/newsletter/pass-write.ts` and `apps/ingest/src/editions/__tests__/creator-history.test.ts` to provide `{ db }`.
- **Behavior and failure paths:** Context tag identity is the db package tag; test mocks and live layers provide the same tag and shape. Missing exports or layer cycles fail typecheck or ingest tests. Curate's direct `new Firestore()` layer is replaced by the shared lazy layer with the same default project/database configuration.
- **Acceptance criteria:** Both duplicate files/tags are gone; no imports of `./firestore-client.js` or `../firestore-client.js` remain in ingest; only `packages/db/src/firestore-client.ts:11` declares the tag; no editions/curate/transform newsletter code uses `.instance` on the client or creates a local `instance` Firestore client layer; ingest editions/newsletter tests, db tests, and typechecks pass.
- **Verification:** `grep -rn "firestore-client.js" apps/ingest/src` returns no hits; `grep -rn "@pokedojo/FirestoreClient" apps packages scripts --include='*.ts' | grep -v node_modules` returns exactly one hit at `packages/db/src/firestore-client.ts:11` (match the tag string, not quote style, because the editions declaration spans lines); `grep -rnE "client\\.instance|instance:\\s*new Firestore" apps/ingest/src/editions apps/ingest/src/curate-newsletter.ts apps/ingest/src/transform/newsletter --include='*.ts'` returns no hits; `pnpm --filter @pokedojo/ingest test -- editions transform/newsletter curate-newsletter`; `pnpm --filter @pokedojo/ingest test`; `pnpm --filter @pokedojo/db test`; typechecks.
- **Docs updates:** None.
- **Depends on:** none.
- **Rollback or stop:** Restore files if an Effect layer context mismatch appears; stop and inspect tag typing or curate database configuration rather than adding a second tag.

### Slice 4: Share the capped stream reader

- **Value:** One stream cap state machine handles both form request bodies and tracker-sync envelopes.
- **Scope:** New `apps/web/app/lib/capped-stream.ts`; reduce `request-body.ts` and `envelope.ts` to thin wrappers over it; keep all exported constants and error classes; keep existing tests and add direct shared helper tests if coverage gaps remain.
- **Behavior and failure paths:** Shared helper handles declared Content-Length over limit, body missing, chunked overflow, drain deadline, cancel on timeout, lock release, and read errors. Wrappers map too-large and unreadable outcomes to existing `RequestBodyError`, `EnvelopeError`, and `PayloadTooLargeError` shapes, including `limit` on `PayloadTooLargeError`; envelope still decodes UTF-8 text.
- **Acceptance criteria:** `readChunks` / `drainChunks` exist only in the shared module; request-body and envelope tests pass unchanged; any added helper tests cover streamed overflow, timeout, cancel, and error mapping.
- **Verification:** `pnpm --filter web test -- app/lib/request-body.test.ts app/features/tracker-sync/envelope.test.ts`; full `pnpm --filter web test`; web typecheck and lint; then repo-wide `pnpm lint`, `pnpm typecheck`, and `pnpm test` cover all slices and ticket done criteria.
- **Docs updates:** None.
- **Depends on:** none.
- **Rollback or stop:** Restore duplicated readers if error mapping cannot be preserved; stop if any route response or timeout semantics change.

## Risks and stop points

- Stored slug keys: stop if either policy produces a different string for any documented existing key (`cynthia-s-garchomp`, `n-s-zoroark__...`, `team-rockets-mewtwo-deck`).
- Record coercion: stop if any call site expects arrays as records or relies on malformed JSON throwing; adapt the helper set with explicit call-site behavior rather than broadening `toRecord`.
- Stream cancellation and deadline tests are timing-sensitive; keep existing behavior exactly and rerun both suites in isolation if load causes flakiness.
- Firestore tag identity: all three declarations must collapse to the db export and `{ db }` shape; test mocks must use the db export, and `curate-newsletter.ts` must keep the same target project/database after switching to `FirestoreClientLive`.
- Existing `normalizeGlossaryKey` behavior is used by publish matching; if delegated to `slugify`, verify its tests and retired glossary checks still pass.
- Post-release follow-up from the ticket remains required: after the next scheduled ingest transform run, confirm no stored slug mismatches appear for apostrophe-containing archetype profiles, matchup baselines, and glossary terms. Record the check in the release/follow-up report; expected outcome is no key changes from current stored IDs.

## Open questions

None.
