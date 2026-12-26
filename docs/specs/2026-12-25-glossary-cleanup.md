---
title: Glossary cleanup and review hardening (code-change spec)
status: active
date: 2026-12-25
---

# Glossary cleanup and review hardening (code-change spec)

## Source

- Plan: `docs/plans/2026-12-25-glossary-cleanup.md` (active).
- PR: [#589](https://github.com/cdierkens/pokedojo/pull/589), branch `fix/glossary-cleanup`.
- Glossary and ADRs: `CONTEXT.md` terms Glossary and The Academy. Existing ADRs remain unchanged.
- Review evidence: `docs/reports/review-change-589-round-1.report.json` through round-6, plus plan/spec challenge reports.
- No existing plan/spec checker report existed before this SDLC validation pass.

## Change summary

Clean the public glossary to curated terms, hide drafts, sort alphabetically, reconcile Firestore reproducibly, harden refiner identity/retired matching, preserve pipeline metadata, and remove the obsolete generated-MDX seeding path and services.

## Touchpoints

- `apps/web/app/routes/academy.glossary.tsx`: request `minConfidence: "verified"`; remove card-verb category mapping.
- `packages/logic/src/glossary.ts`: empty-query alphabetical sort by `name` with `sensitivity: "base"` and ID tiebreaker; preserve weighted search scoring.
- `apps/ingest/src/context/tcg-glossary.ts`: remove card-verb entries/type/section; fix Check-Step KO, Regional Championship, and Lethal definitions; retain curated terms.
- `apps/web/app/content/glossary/check-step-ko.mdx`: replaces `check_step_ko.mdx`; valid ID, aliases, related target `lethal`, corrected Check-Step KO definition.
- `apps/web/app/content/glossary/lethal.mdx`: replaces `checkmate.mdx`; merged Lethal entry, valid LogicNode, corrected Dojo Discipline.
- `apps/web/app/content/glossary/check_step_ko.mdx`, `checkmate.mdx`: deleted/renamed to the canonical entries above.
- `apps/web/app/content/glossary/liability.mdx`, `prize_mapping.mdx`, `slot_conflict.mdx`, `thinning.mdx`: alias/related cleanup.
- `apps/ingest/src/context/glossary-hygiene.ts`: `RETIRED_GLOSSARY_IDS`, retired aliases (including `n`), `normalizeGlossaryKey`, `isRetiredGlossaryId`, `isRetiredGlossaryTerm`.
- `apps/ingest/src/transform/glossary-refiner/publish.ts`: resolve curated targets before retired checks; accumulate upserts by resolved ID; reject retired IDs/names/aliases when no protected match.
- `apps/ingest/src/transform/glossary-refiner/prompts/extraction.ts`, `prompts/definition.ts`, `schemas.ts`, `aggregate-terms.ts`: remove card-verb from prompt, schema, and category unions; strip straight and curly apostrophes during slugging.
- `packages/types/src/glossary-doc.ts`, `packages/types/src/glossary-doc.test.ts`: `GlossaryCategoryLiteral` is `mechanic | format | slang`.
- `packages/types/src/index.ts`: remove stale `concepts.json` reference in `logicConceptId` description; remove `GlossaryTermSchema`/`GlossaryTerm` exports.
- `packages/types/src/glossary.ts`, `glossary.test.ts`: legacy extractor types deleted.
- `packages/logic/src/index.ts`: remove `./terms/extractor.js` and `./terms/frequency.js` exports.
- `apps/web/app/lib/frontmatter.ts`, `frontmatter.test.ts`: shared glossary parser; optional `frequency`/`weight`; first paragraph as definition; invalid category failure test.
- `packages/db/src/queries/glossary.ts`, `glossary-firestore.ts`, `glossary-firestore.test.ts`: add `deleteMany` and `patchMetadataMany` batching, `listSummaries` raw metadata, and shared metadata patch types; keep list/search filters.
- `packages/db/src/index.ts`: export `GlossaryDocumentSummary`, `GlossaryMetadataPatch`, and `GlossaryMetadataPatchEntry`.
- `scripts/lib/glossary-seed.ts`, `scripts/lib/glossary-seed.test.ts`: pure curated seed build and reconciliation plan; fail closed when the MDX directory is missing or empty, when required MDX filenames are missing or unexpected filenames exist, when an MDX file's frontmatter ID does not match its filename, when TCG entry count or built doc count drifts, or when a seed ID exists only as an undecodable raw summary; no generated-MDX path; raw-summary normalized retired pruning; reuse `GlossaryDocumentSummary` from `@pokedojo/db`.
- `scripts/lib/glossary-firestore-verify.ts`, `glossary-firestore-verify.test.ts`, `scripts/verify-glossary-firestore.mts`: manifest schema, live verification, and targeted metadata restore command using `GlossaryQueries.patchMetadataMany`.
- `scripts/seed-glossary-firestore.mts`: query decoded docs plus raw summaries, dry-run by default, `--apply` writes/deletes, logs target project/database.
- `docs/reports/glossary-cleanup-firestore-sync.json`: committed manifest with counts, retired ids, and 42 shared curated metadata entries.
- `apps/ingest/src/index.ts`: remove `glossary-extract`, `glossary-generate`, and `glossary-merge` commands.
- Deleted legacy files: `apps/ingest/src/glossary-extract.ts`, `glossary-generate.ts`, `glossary-extract.test.ts`, `packages/logic/src/terms/extractor.ts`, `frequency.ts`, their tests, `docs/knowledge-base/concepts.json`, `scripts/seed-glossary.js`, `packages/types/src/glossary.ts`, `packages/types/src/glossary.test.ts`.
- `.gitignore`: remove `apps/web/app/content/glossary-generated/`.
- `docs/INDEX.md`: add Glossary Cleanup spec row; update Glossary/Refiner rows and Last updated date.
- `CONTEXT.md`: clarify curated glossary sources seed Firestore `glossary` read by `apps/web`.
- `docs/knowledge-base/core-concepts.md`: corrected Check-Step KO wording.

## Data shapes and interfaces

- `GlossaryCategory = "mechanic" | "format" | "slang"`.
- `GlossaryDoc` unchanged in fields; `discipline` remains optional display axis.
- `GlossaryDocumentSummary = { id: string; confidence?: GlossaryDoc["confidence"] }`.
- `GlossaryQueries` additions:
  - `deleteMany(ids: readonly string[]): Effect.Effect<number, GlossaryWriteError>` deletes in batches of 500 and returns count.
  - `patchMetadataMany(entries: readonly GlossaryMetadataPatchEntry[]): Effect.Effect<number, GlossaryWriteError>` merges only the five preserved metadata fields (`createdAt`, `frequency`, `lastRefinedAt`, `sourceRefs`, `usageContexts`) in batches of 500 and returns count.
  - `listSummaries(): Effect.Effect<GlossaryDocumentSummary[], GlossaryQueryError>` reads raw doc IDs/confidence without schema filtering.
- `GlossarySyncPlan = { deletes: readonly string[]; upserts: readonly GlossaryDoc[] }`.
- `GlossaryFrontmatterSchema` fields: `aliases: string[]`, `category: display discipline default "Game State"`, `frequency?: number`, `id: string`, `name: string`, `related: string[]`, `weight?: number`.
- `GlossarySyncManifest` fields: `schemaVersion: 1`, `capturedAt: string`, `collection: "glossary"`, `project: string`, `database: string`, `expectedCounts: { total, curated, extracted, drafts }`, `retiredIds: string[]`, `sharedCuratedMetadata: Array<{ id, createdAt, lastRefinedAt, frequency, sourceRefs, usageContexts }>`.
- Retired term matching normalizes lowercase, removes apostrophes, collapses non-alphanumerics to hyphens, and trims hyphens.

## Behavior and failure paths

- Web loader: always requests `minConfidence: "verified"`; `GlossaryQueries.list` translates that to confidence in `["verified", "curated"]`; draft/extracted docs never reach the page.
- Sort: empty query sorts by `name.localeCompare(other, "en", { sensitivity: "base" })`, then ID; non-empty query uses existing relevance score.
- Seed build: TCG_GLOSSARY entries first, curated MDX overlays second. Overlay unions aliases, uses MDX definition/name/related/discipline, applies MDX frequency/weight only when declared, and keeps TCG weight otherwise. A missing or MDX-empty glossary directory, missing or unexpected MDX filenames, an MDX frontmatter ID that differs from its filename stem, duplicate MDX IDs, a TCG glossary count other than 38, or a built doc count other than 47 fail closed instead of producing a partial or substituted seed plan.
- Seed reconciliation: fails closed when a raw summary seed ID is absent from decoded docs, then deletes normalized retired IDs/variants and stale curated/verified docs absent from curated seed IDs; preserves non-retired extracted/draft docs. Upserts preserve existing `createdAt`, `frequency`, `lastRefinedAt`, `sourceRefs`, `usageContexts`.
- Seed CLI: no writes without `--apply`; logs `project` and `database`; dry run reports upsert and delete-plan counts and stale IDs; on a clean live collection the plan is 47 upserts and 0 deletes, while a stale environment includes only existing retired/stale IDs.
- Refiner publish: resolve curated lookup by normalized name/alias before retired check; protected curated/verified docs always accumulate frequency/sourceRefs/usageContexts; duplicate aggregated terms resolving to one doc merge into one upsert; new terms skip retired IDs/names/aliases; draft/extracted updates merge aliases, keep the longer definition, replace categories when incoming categories are non-empty, and add frequency/sourceRefs/usageContexts.
- Frontmatter parse: first non-heading paragraph is definition; invalid category or missing required fields throw.
- Firestore failures: `deleteMany` and `patchMetadataMany` commit rejections map through `classifyGlossaryError` to `FirestoreUnknownError`; both batch in chunks of 500 entries.
- Verification: `scripts/verify-glossary-firestore.mts` decodes the manifest, checks live `firestoreProjectId()`/`firestoreDatabaseId()` against `manifest.project`/`manifest.database` before any restore or verification (logs the target and fails on mismatch unless `--allow-target-mismatch`), reads live docs/summaries, checks expected counts, no card-verb/category retired variants, related resolution, no cross-document alias collisions, and all 42 shared curated metadata entries. `--restore-metadata` calls `GlossaryQueries.patchMetadataMany` to update only the five metadata fields for existing curated/verified manifest IDs, then verifies. On failure, the CLI prints every failed invariant.
- Legacy path: no code reads `glossary-generated`; generated/extract/merge services and CLI, old `packages/logic/src/terms` modules, and legacy `GlossaryTerm` types are removed.

## Test cases

- `packages/logic/src/glossary.test.ts`: empty query sorts case-insensitively by name with ID tiebreaker, sensitivity base required, fixture conflicts name order with ID order, and input order conflicts with tiebreak winner; weighted partial search still works.
- `apps/ingest/src/context/__tests__/tcg-glossary.test.ts`: no card-verb entries; required new terms present; Check-Step KO has no Adrenabrain; Regional says draws players; context sections exclude Card-as-Verb.
- `apps/ingest/src/transform/glossary-refiner/__tests__/publish.test.ts`: isolated retired ID-only, name-only (curly apostrophe) and alias-only skips; bare N skip; curated slug mismatch maps to curated ID (League Cup -> cups); protected collision terms update; duplicate resolved terms merge frequency/refs; categories replace when incoming non-empty; curated terms keep definitions and accumulate frequency/sourceRefs/usageContexts; draft/extracted updates keep the longer existing definition and accumulate frequency/sourceRefs/usageContexts.
- `apps/ingest/src/transform/glossary-refiner/__tests__/aggregate-terms.test.ts`: curly and straight apostrophes removed from slug IDs and aliases deduplicated case-insensitively.
- `apps/ingest/src/transform/glossary-refiner/__tests__/schemas.test.ts`: card-verb rejected.
- `packages/types/src/glossary-doc.test.ts`: card-verb rejected.
- `apps/web/app/features/glossary/academy-glossary-route.test.ts`: loader calls `list({ minConfidence: "verified" })`, excludes draft/extracted.
- `apps/web/app/lib/frontmatter.test.ts`: frequency/weight optional; invalid category throws; first paragraph definition with following LogicNode ignored.
- `packages/db/src/queries/glossary-firestore.test.ts`: list confidence where filter and filtered query `.get()`; listSummaries raw docs including malformed; deleteMany target IDs, 501-ID two-batch split, commit failure mapping; patchMetadataMany distinct multi-entry IDs/payloads, 501-entry two-batch split including second-chunk target and metadata, empty no-op, and commit failure classification.
- `scripts/lib/glossary-seed.test.ts`: 47 curated docs, unique IDs, no cross-document alias collisions, no missing related IDs, no undefined values, no card-verb; overlay aliases/weight; plan deletes the exact stale/retired summaries present including normalized retired variants and preserves pipeline fields; clean collection plan is exactly 47 upserts and 0 deletes with no absent retired IDs in the delete list; missing directory, empty directory, count-neutral missing-plus-extra MDX substitution, unexpected MDX file, filename-preserving MDX ID relabel to existing and new IDs, overwritten required MDX file with different id, missing TCG entry count drift, and raw-summary-only undecodable seed ID all fail closed.
- `scripts/lib/glossary-firestore-verify.test.ts`: manifest match passes; reports each of the five metadata field drifts, missing related IDs, retired variants, and cross-document alias collisions; full payload equality; restore selection includes curated/verified only and excludes extracted/draft/missing docs; manifest target guard accepts matching project/database, rejects mismatches unless explicitly overridden, and failure formatting lists every error.

## Verification

- `pnpm --filter @pokedojo/scripts exec vitest run lib/glossary-seed.test.ts lib/glossary-firestore-verify.test.ts`
- `pnpm --filter @pokedojo/logic exec vitest run src/glossary.test.ts`
- `pnpm --filter @pokedojo/db exec vitest run src/queries/glossary-firestore.test.ts`
- `pnpm --filter @pokedojo/ingest exec vitest run src/transform/glossary-refiner/__tests__/publish.test.ts src/transform/glossary-refiner/__tests__/aggregate-terms.test.ts src/transform/glossary-refiner/__tests__/schemas.test.ts src/context/__tests__/tcg-glossary.test.ts`
- `pnpm --filter web exec vitest run app/features/glossary/academy-glossary-route.test.ts app/lib/frontmatter.test.ts`
- `pnpm tsx scripts/seed-glossary-firestore.mts` (dry run): on the clean production shared collection (66 docs with 19 extracted), 47 upserts and 0 deletes; on a stale snapshot, stale IDs from raw summaries are listed and no writes occur; on an empty environment, 47 upserts and 0 deletes with no extracted docs.
- `pnpm tsx scripts/seed-glossary-firestore.mts --apply`: writes the 47 curated docs, creating missing curated docs on an empty environment and deleting only stale/retired IDs present in raw summaries; preserves existing metadata for existing curated docs.
- `pnpm tsx scripts/verify-glossary-firestore.mts --restore-metadata`: run after `--apply` on the production shared collection, or idempotently on the clean final collection; validates target project/database against the manifest, restores the five manifest metadata fields for existing curated/verified shared docs, then verifies. On an empty or partial environment, restore still updates the 42 existing shared docs after apply, but verification exits nonzero for count mismatches (`Extracted count 0 != expected 19`, `Total count 47 != expected 66`) because the manifest describes the production shared collection; populate the 19 extracted docs through extraction or capture a new manifest before expecting verification to pass. Running restore before apply on a stale environment exits nonzero because stale docs remain; resume from apply.
- `pnpm tsx scripts/verify-glossary-firestore.mts`: scoped to the manifest's production shared collection; expects total 66, curated 47, extracted 19, drafts 0, sharedMetadataChecked 42, and zero errors.
- `pnpm lint && pnpm typecheck && pnpm test`
- `gh pr checks 589`

## Docs and migration

- Added/updated docs: `docs/plans/2026-12-25-glossary-cleanup.md`, this spec, `docs/reports/glossary-cleanup-firestore-sync.json`, `docs/INDEX.md` (spec row, Glossary/Refiner rows, Last updated), `CONTEXT.md` data ownership, `docs/knowledge-base/core-concepts.md`, `apps/web/app/content/glossary/check-step-ko.mdx`, `lethal.mdx`, and related alias/related MDX edits.
- Kept `docs/reports/review-change-589-round-1/2/3/4/5/6.report.json`; add plan/spec challenge reports. A fresh final review-change report is the next required SDLC gate after plan and spec acceptance and before merge.
- Removed legacy files: `docs/knowledge-base/concepts.json`, `scripts/seed-glossary.js`, generated-MDX seed path, legacy extract/generate/merge code and CLI, `packages/logic/src/terms/*`, `packages/types/src/glossary.ts` and its test/exports.
- Firestore migration: the committed manifest `docs/reports/glossary-cleanup-firestore-sync.json` records expected counts, retired IDs, and the 42 shared curated metadata entries for the production shared collection (which already has the 19 extracted docs). Sequence: (1) run `pnpm tsx scripts/seed-glossary-firestore.mts` dry run and inspect the plan (clean production: 47 upserts/0 deletes; stale: 47 upserts and only present stale/retired deletes); (2) run `--apply` to create or prune curated docs while preserving existing metadata; (3) run `pnpm tsx scripts/verify-glossary-firestore.mts --restore-metadata` to validate the live target against the manifest and restore `createdAt`, `lastRefinedAt`, `frequency`, `sourceRefs`, and `usageContexts` on existing curated/verified shared docs, then verify; (4) run `pnpm tsx scripts/verify-glossary-firestore.mts` to confirm counts, metadata, related IDs, aliases, and retired-term absence. On the clean final collection these commands are idempotent. On an empty or partial environment, `--apply` creates the 47 curated docs and restore fills the 42 shared metadata entries, but verification exits nonzero (`Extracted count 0 != expected 19`, `Total count 47 != expected 66`) because the manifest scopes to the production shared collection; run extraction to populate the 19 extracted docs or capture a new manifest before expecting a pass. Verification does not depend on ephemeral `/tmp` files.

## Scope

This spec covers only glossary curation, read/filter/sort behavior, seed/refiner reconciliation, related types/DB queries, tests, docs, verification manifest/tooling, and legacy generated-MDX removal. It does not add new product surfaces, collections, or external dependencies.

## Open gaps

None open for code or data behavior. Review rounds 1-6 found issues that were fixed in the branch commits. The plan/spec challenge reports supply the missing plan and spec checker evidence; a fresh final review-change report remains required after those gates pass and before merge. The advisory duplicated discipline vocabulary remains a low-severity follow-up.

## Rollback

To roll back: first, while the slice scripts and manifest are still present, run `pnpm tsx scripts/verify-glossary-firestore.mts --restore-metadata`; it restores only the five metadata fields on existing curated/verified shared docs and refuses a target that mismatches the manifest. Then revert the branch commits or merged PR. Running the command after revert is impossible because the script and manifest are removed by the revert. Deleted Firestore docs are not stored in the metadata manifest and require a Firestore export/backup to restore. Do not run the pre-PR seed script after restoring metadata: `29947c49:scripts/seed-glossary-firestore.mts` writes unconditionally (no `--apply`) and resets `createdAt`, `lastRefinedAt`, `frequency`, `sourceRefs`, and `usageContexts`; if an older seed is run, run the metadata restore again afterward while the slice commit's script is available.
