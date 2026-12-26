---
title: Glossary cleanup and review hardening
status: active
date: 2026-12-25
---

# Glossary cleanup and review hardening

## Ticket

PR [#589](https://github.com/cdierkens/pokedojo/pull/589) on branch `fix/glossary-cleanup` (no linked GitHub issue or stage labels; PR verified through `gh pr view 589`).

Problem: the live `/academy/glossary` page exposes 18 unreviewed LLM draft entries because the loader requests `minConfidence: "draft"`. The curated set also contains single-card verbs, duplicate `Check-Step KO` entries, overlapping `Checkmate`/`Lethal` concepts, alias collisions, dead `related` links, weight-based ordering, and low-value drafts. Three review rounds then exposed gaps in Firestore reconciliation, refiner identity matching, generated-MDX compatibility, and restored pipeline metadata.

Intended outcome: a smaller, accurate, alphabetical glossary that shows only curated or verified terms, keeps pipeline metadata intact, reconciles Firestore reproducibly from committed code, refuses retired terms without blocking live curated terms, verifies live data against a committed manifest, and removes the obsolete generated-MDX seed path.

Done criteria:

- `/academy/glossary` loads only `curated` and `verified` docs and sorts alphabetically by name when no query is present.
- Curated live set has 47 terms, no card verbs, no duplicates, no cross-document alias collisions, and all `related` IDs resolve.
- Live Firestore preserves pre-cleanup `createdAt`, `lastRefinedAt`, `frequency`, `sourceRefs`, and `usageContexts` for all 42 shared curated docs, verified against `docs/reports/glossary-cleanup-firestore-sync.json`.
- `pnpm tsx scripts/verify-glossary-firestore.mts` passes against live Firestore.
- Seed reconciliation is dry-run by default, requires `--apply` to write, prunes stale curated/verified docs and normalized retired variants, and preserves non-retired hidden extracted/draft docs.
- Refiner resolves curated docs by normalized name/alias before retired checks, accumulates duplicate resolved terms, and refuses retired variants.
- Legacy generated-MDX seeding and its obsolete extract/generate/merge services, CLI commands, and legacy `GlossaryTerm` types are removed.
- `pnpm lint`, `pnpm typecheck`, `pnpm test`, and PR CI pass.

## Scope and non-goals

In scope:

- Loader confidence filter and alphabetical default ordering.
- Curated glossary content cleanup and domain corrections.
- Shared glossary seed build/reconciliation module, retired-term hygiene, and committed verification manifest/tooling.
- Refiner identity resolution, retired guard ordering, and duplicate accumulation.
- Shared glossary MDX frontmatter schema and first-paragraph definition parsing.
- DB glossary query additions for raw summaries and delete batching.
- Removal of the legacy generated-MDX seed path, obsolete extract/generate/merge code, and obsolete legacy glossary types.
- Review reports for rounds 1-6 and SDLC challenge evidence.

Non-goals:

- No new glossary UI layout, search feature, authentication, or route.
- No migration of unrelated Firestore collections.
- No change to `raw_items` or BigQuery ingest architecture.
- No new glossary categories or product taxonomy.
- No automatic verification or publishing of LLM drafts; drafts remain hidden.

## Behavior and systems model

Local curated sources are `apps/ingest/src/context/tcg-glossary.ts` and `apps/web/app/content/glossary/*.mdx`. `scripts/lib/glossary-seed.ts` builds the curated Firestore seed docs and a reconciliation plan. `scripts/seed-glossary-firestore.mts` reads decoded docs plus raw summaries, computes deletes for stale curated/verified docs and retired IDs/variants, and only writes when `--apply` is passed.

The web loader reads Firestore through `GlossaryQueries.list({ minConfidence: "verified" })`, maps docs to concepts, and `searchGlossary` sorts alphabetically by name for empty queries with an ID tiebreaker. Non-empty queries keep weighted relevance scoring.

The glossary refiner in `apps/ingest/src/transform/glossary-refiner/` publishes extracted terms to Firestore. It resolves aggregated terms to curated/verified docs by normalized name, alias, and ID before applying retired guards. Multiple aggregated terms resolving to one document are accumulated before `batchUpsert`. Retired terms are normalized and compared by term key; live curated docs take precedence over retired-key matches. `card-verb` is removed from types, prompts, schemas, seed, and API mapping.

`scripts/verify-glossary-firestore.mts` verifies live docs and raw summaries against `docs/reports/glossary-cleanup-firestore-sync.json`. It checks the live target against manifest project/database before restoring or verifying (fails on mismatch unless explicitly overridden); `--restore-metadata` restores only the five preserved metadata fields for existing curated/verified shared docs, then verifies, and failures print every failed invariant.

## Decisions and rejected alternatives

- **Keep Lethal, remove Checkmate:** Lethal is the common competitive term; the merged entry describes taking all of one's own remaining Prize cards this turn, and checkmate stays an alias rather than a second entry.
- **Remove all single-card verbs:** card-specific verbs age with rotation and duplicate mechanic terms. `Boss'd` is covered by Gusting; the rest are retired. Bare `N` is retired with `N'd` to prevent a hidden single-letter card entry.
- **Retired IDs plus normalized retired keys:** exact IDs alone could not stop variants such as `bossed` or `professor's research`; normalized checks apply only when no live curated doc matches.
- **Drop the legacy generated-MDX seed path:** the path was gitignored, absent from HEAD, carried conflicting underscore slugs/categories, and duplicated the Firestore refiner's ownership of extracted terms. The rejected alternative was keeping and repairing the generator/seed contract.
- **Seed dry-run by default with `--apply`:** deletion is irreversible in Firestore. This is intentionally stricter than the old upsert-only script but is weaker than `scripts/commands/prune-retired-sets.ts`, which requires named targets and `--confirm`. The committed manifest plus `verify-glossary-firestore.mts --restore-metadata` provides durable verification and targeted metadata recovery; a future hardening pass may add named-target confirmation or a delete cap.
- **Restore pre-cleanup pipeline metadata:** the round-1 seed overwrote timestamps and provenance; restoring from the captured pre-cleanup snapshot preserves user-visible frequency and future accumulation. The restored snapshot fields and expected counts are committed in `docs/reports/glossary-cleanup-firestore-sync.json`.
- **Shared frontmatter parser/schema:** one contract for MDX parsing, with optional `frequency`/`weight` and first-paragraph definition extraction, replaces the ad hoc regex parser.

Human approval recorded from the 2026-12-25 session: the human approved the audit suggestions and fixes, explicitly authorized fixing the round-2 items, chose Option 2 to drop the generated-MDX path, and asked to follow the SDLC.

## Planning lenses

- **Lenses:** Data and API, because this work changes Firestore glossary docs, reconciliation queries, refiner publish, shared schemas, and the Academy loader. Trigger paths: `apps/ingest/src/transform/glossary-refiner/publish.ts`, `packages/db/src/queries/glossary.ts`, `packages/db/src/queries/glossary-firestore.ts`, `scripts/lib/glossary-seed.ts`, `scripts/seed-glossary-firestore.mts`, `apps/web/app/lib/frontmatter.ts`, `apps/web/app/routes/academy.glossary.tsx`. Reason: correctness depends on schema/identity contracts across these paths, not UI primitives.
- **Reused pieces:** `packages/db/src/queries/glossary.ts` and `glossary-firestore.ts` Effect service and batching pattern; `packages/types/src/glossary-doc.ts` `GlossaryDocSchema`/`GlossarySourceRefSchema`; `apps/web/app/lib/frontmatter.ts` shared parser; `apps/ingest/src/transform/glossary-refiner/publish.ts` existing publish flow; `apps/ingest/src/context/tcg-glossary.ts` curated source; `apps/web/app/routes/academy.glossary.tsx` loader; `packages/logic/src/glossary.ts` search sort; `@pokedojo/db` `GlossaryDocumentSummary` type is reused by `scripts/lib/glossary-seed.ts` rather than duplicated.
- **Missing shared pieces:**
  - `apps/ingest/src/context/glossary-hygiene.ts` retired IDs/aliases and normalization: **Slice 1**, reused by seed in Slice 1 and refiner in Slice 2.
  - `scripts/lib/glossary-seed.ts` pure curated build and reconciliation plan: **Slice 1**.
  - `GlossaryQueries.deleteMany`, `patchMetadataMany`, and `listSummaries` plus `GlossaryDocumentSummary`/patch types: **Slice 1**, existing query service pattern reused.
  - `scripts/lib/glossary-firestore-verify.ts`, `scripts/verify-glossary-firestore.mts`, and `docs/reports/glossary-cleanup-firestore-sync.json`: **Slice 1** verification/recovery.
  - Shared frontmatter schema export/parser extension (`frequency`/`weight`, first-paragraph definition): **Slice 1**, because `glossary-seed.ts` consumes those fields.
  - No new UI primitive, store, collection, or external dependency.

## Slices

### Slice 1: Curated glossary cleanup, Firestore reconciliation, and visible page behavior

- **Value:** A reader sees only the cleaned 47-term curated glossary in alphabetical order, while Firestore sync is reproducible and verified from committed code and manifest.
- **Scope:** remove six card verbs; merge Check-Step KO duplicates and Checkmate into Lethal; curate 10 useful terms; add 5 core terms; correct aliases and related IDs; switch loader to verified; alphabetical default sort; correct Check-Step KO, Lethal, and Regional wording; add `glossary-hygiene.ts`, `glossary-seed.ts` with fail-closed expected-MDX-filename/per-file-ID validation, curated count identity, and undecodable seed-ID guards, raw summaries/deleteMany, dry-run/apply gate; extend the shared frontmatter schema/parser (`frequency`/`weight`, first-paragraph definition) and update `apps/web/app/lib/frontmatter.ts`; restore live metadata from committed manifest via verify script; update MDX overlays and `docs/knowledge-base/core-concepts.md`.
- **Behavior and failure paths:** empty query sorts case-insensitively with ID tiebreak; non-empty query keeps weighted ranking; draft/extracted docs never render; undecodable docs are dropped for display but visible to raw summary reconciliation; no related target may be missing; seed writes only with `--apply`; metadata restore only updates curated/verified shared docs; verification fails loudly on count, metadata, related, collision, or retired-variant drift.
- **Acceptance criteria:** 47 curated docs, 0 drafts, 0 card-verb curated entries, no cross-document alias collisions, all related IDs resolve, sort fixture proves name order over ID-only order with case-insensitive ID tiebreak, loader test asserts `minConfidence: "verified"`, frontmatter tests cover optional frequency/weight, first-paragraph parsing, and invalid category, seed test proves 47 curated build/reconciliation/delete variants and fails closed on missing/empty MDX, count-neutral substitution, unexpected files, per-file MDX ID mismatches to existing/new IDs, TCG count drift, and raw-summary-only undecodable seed IDs, live verify command passes, verify helper tests cover full payload, all five metadata drifts, alias collisions, target mismatch, and failure formatting, DB tests cover distinct multi-entry metadata patches and second-chunk targets, and `scripts/lib/glossary-firestore-verify.test.ts` covers pass/failure checks.
- **Verification:** `pnpm --filter @pokedojo/logic exec vitest run src/glossary.test.ts`, `pnpm --filter @pokedojo/ingest exec vitest run src/context/__tests__/tcg-glossary.test.ts`, `pnpm --filter web exec vitest run app/features/glossary/academy-glossary-route.test.ts app/lib/frontmatter.test.ts`, `pnpm --filter @pokedojo/scripts exec vitest run lib/glossary-seed.test.ts lib/glossary-firestore-verify.test.ts`, `pnpm --filter @pokedojo/db exec vitest run src/queries/glossary-firestore.test.ts`, `pnpm tsx scripts/seed-glossary-firestore.mts` (dry run expected 47 upserts/0 deletes on clean final state), `pnpm tsx scripts/seed-glossary-firestore.mts --apply` (isolated snapshot or after dry-run review), `pnpm tsx scripts/verify-glossary-firestore.mts --restore-metadata` (target-guarded, writes only five metadata fields for curated/verified shared docs), `pnpm tsx scripts/verify-glossary-firestore.mts`, `pnpm lint && pnpm typecheck && pnpm test`.
- **Docs updates:** this plan, cleanup spec, `docs/INDEX.md` Glossary row/status/date, `CONTEXT.md` data ownership lines, `docs/knowledge-base/core-concepts.md`, sync manifest.
- **Depends on:** none.
- **Rollback or stop:** before reverting the slice, run `pnpm tsx scripts/verify-glossary-firestore.mts --restore-metadata` from the slice commit/tag (after revert the script and manifest are gone). The manifest restores only metadata for shared curated docs; deleted Firestore docs require a backed-up export. Stop if verify fails, target project/database mismatches the manifest, or pre-cleanup metadata cannot be matched.

### Slice 2: Refiner identity hardening and legacy path removal

- **Value:** Future refiner runs update curated terms without losing provenance or creating retired variants, and the obsolete generated-MDX workflow no longer exists to reintroduce incompatible IDs/categories.
- **Scope:** add retired aliases including `n`; refiner resolves curated targets before retired checks, accumulates duplicate resolved upserts, and refuses retired variants; remove `card-verb` from refiner prompts/schemas/types and API category mapping; normalize curly apostrophes during term slugging; delete legacy `glossary-extract`, `glossary-generate`, `glossary-merge` services/CLI and old `packages/logic` terms modules and `packages/types` `glossary.ts`; delete stale `concepts.json`, `seed-glossary.js`, `.gitignore` generated path.
- **Behavior and failure paths:** protected curated collision terms update frequency/provenance; duplicate resolved terms merge counts/refs; retired alias-only new terms are skipped; retired variants in raw summaries are pruned; categories replace current categories when incoming non-empty; no generated-MDX seed input exists.
- **Acceptance criteria:** protected collision tests for Mirror Match, Check-Step KO, Lethal, Regional, PTCGL; duplicate League Cup/Cups accumulation; isolated `N`/ID-only/name-only (curly apostrophe)/alias-only retired skips; aggregate slugify removes curly and straight apostrophes; raw retired summaries deleted; category-replacement test; deleteMany/patchMetadataMany target/chunk/failure assertions; no legacy generated-MDX path/services/types/exports remain.
- **Verification:** `pnpm --filter @pokedojo/ingest exec vitest run src/transform/glossary-refiner/__tests__/publish.test.ts src/transform/glossary-refiner/__tests__/schemas.test.ts`, `pnpm --filter @pokedojo/scripts exec vitest run lib/glossary-seed.test.ts`, `pnpm --filter @pokedojo/types exec vitest run src/glossary-doc.test.ts`, `pnpm lint && pnpm typecheck && pnpm test`, `gh pr checks 589`.
- **Docs updates:** cleanup spec, plan, review reports, `docs/INDEX.md` stale feature rows, `CONTEXT.md`, `.gitignore`.
- **Depends on:** Slice 1.
- **Rollback or stop:** revert Slice 2; stop if any curated collision regresses or live verify fails after sync.

## Risks and controls

- **Risk:** deleting stale Firestore docs or restoring metadata in the wrong environment. **Control:** dry-run default, explicit `--apply`, target project/database logging; verify script compares `firestoreProjectId()`/`firestoreDatabaseId()` against manifest project/database and fails on mismatch unless explicit `--allow-target-mismatch`; committed manifest and verify command; stop after dry-run if target or counts differ from expected. This remains weaker than `prune-retired-sets.ts` named-target confirmation and delete cap; that hardening remains a follow-up if automated runs are added.
- **Risk:** losing pipeline metadata on reseed or rollback. **Control:** preserve `createdAt`, `lastRefinedAt`, `frequency`, `sourceRefs`, `usageContexts`; manifest records the 42 shared curated values; `verify-glossary-firestore.mts --restore-metadata` restores only those five fields for existing curated/verified docs and only after target check. Run metadata restore before reverting the slice (script/manifest are removed by revert); do not run the older seed checkout after restoring because it writes unconditionally and resets those fields; if older seed runs, restore again afterward. Deleted docs are not recovered by the metadata manifest and require a Firestore export/backup.
- **Risk:** hiding live curated docs behind retired-key matching. **Control:** resolve curated targets first; regression tests for all five collisions.
- **Risk:** removing legacy path breaks a manual workflow. **Control:** path was gitignored and absent from HEAD; obsolete CLI/services and types are removed intentionally; only historical docs/plans mention old command names.
- **Risk:** branch drift or merge conflicts with `origin/main`. **Control:** fetch and rebase onto latest `origin/main` before validation; resolve `docs/INDEX.md` by keeping both the new main spec row (`Deck Builder Layout`) and the Glossary Cleanup row; rerun full checks, live read-only verification, and CI on the rebased signed HEAD before merge.
- **Risk:** residual duplicated discipline vocabulary (review F8 advisory). **Control:** current values align and tests cover category compatibility; future centralization can be a follow-up.

## System state and docs

- Current-state docs updated: `CONTEXT.md` data ownership, `docs/INDEX.md` Glossary row/refiner status/date, `docs/knowledge-base/core-concepts.md`.
- Legacy sources removed: `docs/knowledge-base/concepts.json`, `scripts/seed-glossary.js`, generated-MDX seed path, legacy `glossary-extract`/`glossary-generate`/`glossary-merge` services and CLI, `packages/logic/src/terms/*`, `packages/types/src/glossary.ts`.
- Reports: `docs/reports/review-change-589-round-1/2/3/4/5/6.report.json`, `docs/reports/glossary-cleanup-firestore-sync.json`, plan/spec challenge reports, fresh final review report, PR verification.
