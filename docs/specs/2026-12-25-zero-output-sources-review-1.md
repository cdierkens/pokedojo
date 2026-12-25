---
title: Resolve remaining zero-output ingest sources (review 1)
status: superseded
date: 2026-12-25
Supersedes: docs/specs/2026-12-25-zero-output-sources.md
---

# Resolve remaining zero-output ingest sources (review 1)

## Source

- Ticket: [#594](https://github.com/cdierkens/pokedojo/issues/594)
- Plan: `docs/plans/2026-12-25-zero-output-sources.md` (`active`)
- Review finding report: `docs/reports/review-change-594-round-1.report.json`
- Findings addressed: F1 (low/fix) shared raw-item identity constants, F2 (low/fix) `TournamentMetadata.tournament_id` contract.
- Rejected finding: F3 (no change; untracked registered sources were already excluded from trigger CLI before this change).
- Glossary and ADRs: none; ADR 0011 still governs identity.

## Change summary

This review-fix revision addresses the two accepted low/fix architecture findings inside the approved plan and behavior. No product, scope, or behavior decisions change. Limitless and RSS lookup/write paths share module-level raw-item identity constants, RSS feed config content types are constrained to the supported identity slice, and `TournamentMetadata` declares `tournament_id` with hashed-unit-id fallback preserved. Existing tests and the original spec's verification and post-deploy QA remain in force.

## Code touchpoints

### Limitless decklists

- `apps/ingest/src/sources/limitless-decklist-source.ts`:
  - Add a module-level identity constant near the existing constants:
    ```ts
    const LIMITLESS_DECKLIST_IDENTITY = {
      contentType: "deck_list",
      platform: "official",
      source: "limitless",
    } as const;
    ```
  - In `loadExistingLimitlessDeckIds`, use `contentTypes: [LIMITLESS_DECKLIST_IDENTITY.contentType]`, `sources: [LIMITLESS_DECKLIST_IDENTITY.source]`, and `where: [\`JSON_VALUE(metadata, '$.platform') = '${LIMITLESS_DECKLIST_IDENTITY.platform}'\`]`.
  - In `work()`, write `platform: LIMITLESS_DECKLIST_IDENTITY.platform` in `deckData`, `content_type: LIMITLESS_DECKLIST_IDENTITY.contentType`, and `source: LIMITLESS_DECKLIST_IDENTITY.source` in the row.
  - Add `readonly tournament_id: string` to `TournamentMetadata`.
  - Type discovery `players` as `TournamentDeck[]` (use `const deckId = deckIdMatch[1]; if (!deckId) return;` and `deck_id: deckId`) and `units` as `{ id: string; metadata: TournamentMetadata }[]`.
  - In `readTournamentMetadata`, compute `const tournamentId = typeof record.tournament_id === "string" ? record.tournament_id : unit.id;` and return both `id: tournamentId` and `tournament_id: tournamentId` on the parsed `TournamentMetadata`.
- `apps/ingest/src/sources/limitless-decklist-source.test.ts`:
  - Keep existing helper/work assertions; add/strengthen identity assertions in the work test (`row.metadata.platform === "official"` alongside existing `row.content_type === "deck_list"` and `row.source === "limitless"`).
  - Add a regression test that a hashed unit with metadata `tournament_id: "550"` writes `metadata.tournament_id === "550"` (already added) and that discovery metadata includes `tournament_id`; existing helper assertions pin query slice and official where clause.
- `apps/ingest/src/sources/rss-feeds-source.ts`:
  - Add a module-level identity constant near constants:
    ```ts
    const RSS_ITEM_IDENTITY = {
      contentTypes: ["article", "podcast"],
      source: "rss",
    } as const;
    export type RssFeedContentType = (typeof RSS_ITEM_IDENTITY.contentTypes)[number];
    ```
  - Change `RssFeedConfig.feeds[].contentType` from `RawItemRow["content_type"]` to `RssFeedContentType` so config cannot declare a type outside the lookup slice.
  - In `loadExistingRssItemIds`, use `contentTypes: [...RSS_ITEM_IDENTITY.contentTypes]` and `sources: [RSS_ITEM_IDENTITY.source]`.
  - In `work()`, write `source: RSS_ITEM_IDENTITY.source`; `content_type: feed.contentType` remains constrained by `RssFeedConfig`.
- `apps/ingest/src/sources/rss-feeds-source.test.ts`:
  - Keep helper query assertions pinning sources `["rss"]` and contentTypes `["article", "podcast"]`; keep work tests pinning article/podcast rows and source `"rss"`.
  - Add a test tying lookup and written identity: with the default config and a fake BigQuery client, `loadExistingRssItemIds` query params' `ri_sources` contain the row source written by `work()` and `ri_contentTypes` contain each configured feed content type written by `work()`.

## Data and interface shapes

- `LIMITLESS_DECKLIST_IDENTITY` is a frozen literal `{ contentType: "deck_list"; platform: "official"; source: "limitless" }`. Lookup slice/where and work row metadata/content_type/source all read from it.
- `RSS_ITEM_IDENTITY` is a frozen literal `{ contentTypes: readonly ["article", "podcast"]; source: "rss" }`. `RssFeedConfig.feeds[].contentType` is the union `"article" | "podcast"`.
- `TournamentMetadata` gains required `readonly tournament_id: string`; emitted unit metadata is typed against `TournamentMetadata`; `readTournamentMetadata` always returns `id` and `tournament_id` resolved from metadata with legacy `unit.id` fallback.
- Row identity, row shapes, `row_id`, chunking, health config, health classifications, Twitter scheduler pause, and docs from the superseded spec are unchanged.

## Test cases

The original spec's 17 test cases remain in force except for the additions below. Because F1/F2 are contract and duplication fixes, the runtime assertions below are regression guards that pass before the refactor unless a literal drifts; the TypeScript checks in `pnpm typecheck` are the contract guards for the new `TournamentMetadata.tournament_id` field and `RssFeedConfig.contentType` constraint, not runtime fail-before tests.

1. **Limitless work identity ties to lookup identity** (`limitless-decklist-source.test.ts`): after `work()` appends a row for `DEFAULT_DECK`, assert `row.metadata.platform === "official"`, `row.content_type === "deck_list"`, `row.source === "limitless"`; helper test asserts lockstep `ri_contentTypes` `["deck_list"]`, `ri_sources` `["limitless"]`, and SQL official where clause. Regression guard: passes before refactor and fails if a literal drifts from the other side.
2. **Limitless TournamentMetadata contract and hashed-id fallback** (`limitless-decklist-source.test.ts`): discovery metadata includes `tournament_id: "550"`; work with hashed unit id and metadata `tournament_id: "550"` writes row `metadata.tournament_id === "550"`; legacy unit without metadata `tournament_id` falls back to `unit.id` and writes `"550"`. Runtime assertions are regression guards; `pnpm --filter @pokedojo/ingest typecheck` is the contract guard that fails if discovery omits `tournament_id` from the typed `TournamentMetadata` unit metadata or `readTournamentMetadata` does not return the required field.
3. **RSS identity lookup/write tie and config constraint** (`rss-feeds-source.test.ts`): helper query params `ri_sources` `["rss"]` and `ri_contentTypes` `["article", "podcast"]`; work writes rows with source `"rss"` and content types from configured feeds; a test with both feed content types asserts each written row content type is included in the helper query's content types and the written row source is included in query sources. Runtime assertions are regression guards; `pnpm --filter @pokedojo/ingest typecheck` is the contract guard that fails if a feed config uses a content type outside the constrained `RssFeedContentType` union.

## Verification commands

- `pnpm --filter @pokedojo/ingest exec vitest run src/sources/limitless-decklist-source.test.ts src/sources/rss-feeds-source.test.ts`
- `pnpm --filter @pokedojo/ingest typecheck`
- `pnpm lint && pnpm typecheck && pnpm test`
- Original spec post-deploy production QA remains required after merge/deploy: verify Cloud Scheduler Twitter job `PAUSED`, `pnpm ops status --json` 16 sources without twitter and pokegym quiet, trigger `rss-feeds` returns discovered 0/dispatched 0 with RSS identity count unchanged, trigger `limitless-decklists` backfills at least 346 missing official decklists and second trigger returns zero.

Expected: targeted tests pass; lint 9/9; typecheck 11/11; test 11/11; post-deploy QA matches original spec.

## Docs and generated updates

- After this revision passes its spec challenge, update only the original spec frontmatter at `docs/specs/2026-12-25-zero-output-sources.md` from `status: active` to `status: superseded` and link this revision from the ticket. Do not rewrite the original spec body.
- No other docs or generated updates beyond the original superseded spec.

## Rollback and stop points

Revert this review-fix commit independently; no behavior or schema change. Stop if typing discovery metadata against `TournamentMetadata` requires a behavior or contract change beyond adding `tournament_id`, or if RSS config constraint breaks an unlisted caller.

## Open gaps

None.
