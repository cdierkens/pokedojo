---
title: Resolve remaining zero-output ingest sources (review 2)
status: superseded
date: 2026-12-25
Supersedes: docs/specs/2026-12-25-zero-output-sources-review-1.md
---

# Resolve remaining zero-output ingest sources (review 2)

## Source

- Ticket: [#594](https://github.com/cdierkens/pokedojo/issues/594)
- Plan: `docs/plans/2026-12-25-zero-output-sources.md` (`active`)
- Review finding report: `docs/reports/review-change-594-round-2.report.json` (F1 low/fix)
- Supersedes: `docs/specs/2026-12-25-zero-output-sources-review-1.md` (currently active; becomes `superseded` after this revision passes its challenge)
- Glossary and ADRs: ADR 0011 defines raw-item identity as `(source_item_id, source, content_type)`.

## Change summary

Address review round 2 finding F1 only: make the RSS existing-identity lookup and discovery filter key on the full RSS identity (content type plus source item id) instead of `source_item_id` alone. No other behavior, scope, schema, health, Twitter, Limitless, or docs changes.

## Code touchpoints

- `apps/ingest/src/sources/rss-feeds-source.ts`:
  - Add an exported type near `RSS_ITEM_IDENTITY`:
    ```ts
    export type ExistingRssItemIds = ReadonlyMap<string, ReadonlySet<string>>;
    ```
  - Change `loadExistingRssItemIds` return type to `Effect.Effect<ExistingRssItemIds, DiscoverError>`. Keep the existing `readLatestRawItems` query (`contentTypes: [...RSS_ITEM_IDENTITY.contentTypes]`, `sources: [RSS_ITEM_IDENTITY.source]`, limit `100_000`) and error mapping unchanged.
  - Build the map by content type:
    ```ts
    const byContentType = new Map<string, Set<string>>();
    for (const row of rows) {
      const ids = byContentType.get(row.content_type) ?? new Set<string>();
      ids.add(row.source_item_id);
      byContentType.set(row.content_type, ids);
    }
    return byContentType;
    ```
  - Change `makeRssFeedsSource` dependency type to `existingItemIds: () => Effect.Effect<ExistingRssItemIds, DiscoverError>`.
  - Do not change candidate metadata shape. Replace the flat filter with a feed-lookup filter so `WorkUnit.metadata.items` stays unchanged:
    ```ts
    const newCandidates = candidates.filter((candidate) => {
      const itemId = candidate.itemId;
      const feedKey = candidate.feedKey;
      if (typeof itemId !== "string" || typeof feedKey !== "string") return true;
      const feed = deps.config.feeds.find((f) => f.feedKey === feedKey);
      if (!feed) return true;
      return !(existingItemIds.get(feed.contentType)?.has(itemId) ?? false);
    });
    ```
  - Leave chunking, unit ids, `work()`, metadata, `row_id`, and row fields unchanged. `work()` already writes `content_type: feed.contentType` and `source: RSS_ITEM_IDENTITY.source`.
- `apps/ingest/src/sources/rss-feeds-source.test.ts`:
  - Change the default test dependency helper to return `new Map<string, ReadonlySet<string>>()`.
  - Update the helper test to assert article and podcast namespaces separately; add a helper test with the same `source_item_id` under both `article` and `podcast` asserting it is present under both keys.
  - Add the cross-content-type regression test inside the existing `describe("loadExistingRssItemIds")` block after `matches the identity written by work rows`, where the local `clientQuerying` helper is in scope: fake BigQuery rows contain an `article` row with `source_item_id: "shared-item"`; `existingItemIds` is wired through `loadExistingRssItemIds(clientQuerying(...))`; feed config is a `podcast` feed whose XML contains item `"shared-item"`. Discovery must return one unit containing that item with id `hashUnitId("shared-item")`.
  - Update existing item-filter and chunking tests to provide `new Map([["article", new Set(["item-old"])]])`.
  - In the lookup/write identity tie test, have the fake query return one latest row per default-config feed built from the existing row fixture with `content_type: feed.contentType` and `source_item_id` set to `item-${feed.feedKey}`. Load `existing = await loadExistingRssItemIds(...)`, then for each feed run `work()` with item id `item-${feed.feedKey}` and assert `existing.get(row.content_type)?.has(row.source_item_id) === true`, captured `ri_sources` equals `[row.source]`, and captured `ri_contentTypes` contains each `feed.contentType`.

## Data and interface shapes

- `ExistingRssItemIds` is `ReadonlyMap<string, ReadonlySet<string>>` mapping `content_type` to the set of existing `source_item_id` values for `source = "rss"`.
- Candidate records and `WorkUnit.metadata.items` are unchanged; the filter resolves each candidate's content type from `deps.config.feeds` by `feedKey`.
- `makeRssFeedsSource` dependency `existingItemIds` returns `Effect<ExistingRssItemIds, DiscoverError>`.
- BQ row shapes, chunking, `WorkUnit` metadata `{ items }`, `row_id`, health config, and all other sources are unchanged.

## Test cases

1. **Helper namespaces identities by content type** (`rss-feeds-source.test.ts`): fake latest rows include `{ content_type: "article", source_item_id: "shared-item" }` and `{ content_type: "podcast", source_item_id: "shared-item" }`; `loadExistingRssItemIds` returns a map whose `"article"` and `"podcast"` sets both contain `"shared-item"` and does not collapse them into one flat set. Fails before implementation because current helper returns a flat `Set`.
2. **Cross-content-type same item id is discovered** (`rss-feeds-source.test.ts`, inside `describe("loadExistingRssItemIds")` after the tie test): fake latest rows contain only an `article` row for `"shared-item"`; podcast feed XML contains `"shared-item"`; discovery emits one unit with item `"shared-item"` and id `hashUnitId("shared-item")`. Fails before implementation because flat `Set` skips the candidate.
3. **Existing RSS tests remain green after map migration** (`rss-feeds-source.test.ts`): empty map preserves feed discovery; article map skips only existing article items; 25/26 chunk tests with article map pass; lookup failure fails closed with `DiscoverError`; helper query assertions remain sources `["rss"]`, contentTypes `["article", "podcast"]`, limit `100000`; work tests unchanged and unit item metadata has no added fields.
4. **Identity tie remains enforced** (`rss-feeds-source.test.ts`): the tie test fake query returns one row per feed with `content_type: feed.contentType` and `source_item_id` set to `item-${feed.feedKey}`; after loading the map and running work for each feed item, assert `existing.get(row.content_type)?.has(row.source_item_id) === true`, captured `ri_sources` equals `[row.source]`, and `ri_contentTypes` contains each configured feed content type.

## Verification commands

- `pnpm --filter @pokedojo/ingest exec vitest run src/sources/rss-feeds-source.test.ts`
- `pnpm --filter @pokedojo/ingest exec vitest run src/sources/limitless-decklist-source.test.ts`
- `pnpm --filter @pokedojo/ingest typecheck`
- `pnpm lint && pnpm typecheck && pnpm test`
- Original and review-1 spec post-deploy production QA remains required after merge/deploy.

Expected: targeted tests pass; lint 9/9; typecheck 11/11; test 11/11; post-deploy QA matches original spec.

## Docs and generated updates

- After this revision passes its spec challenge, change only the frontmatter status of `docs/specs/2026-12-25-zero-output-sources-review-1.md` from `active` to `superseded` and link this revision from ticket #594. Do not rewrite the review-1 spec body.
- No other docs or generated updates.

## Rollback and stop points

- Revert this review-fix commit independently; no behavior outside RSS identity keying changes, no schema/data migration.
- Stop and route to planning if full-identity keying would require changing RSS row identity, `row_id`, feed config content types, or other sources.

## Open gaps

None.
