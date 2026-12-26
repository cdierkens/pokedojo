---
title: Resolve remaining zero-output ingest sources (review 3)
status: active
date: 2026-12-25
Supersedes: docs/specs/2026-12-25-zero-output-sources-review-2.md
---

# Resolve remaining zero-output ingest sources (review 3)

## Source

- Ticket: [#594](https://github.com/cdierkens/pokedojo/issues/594)
- Plan: `docs/plans/2026-12-25-zero-output-sources-review-1.md` (`active`; amendment to `docs/plans/2026-12-25-zero-output-sources.md` which is `superseded`)
- Review escalation report: `docs/reports/review-change-594-round-3.report.json` (F1 low/fix, review-3 unit-id content type; F2 low/fix, podcast skip regression test; fix-loop-cap; human approved continuing fix cycle 2026-12-25)
- Active prior spec: `docs/specs/2026-12-25-zero-output-sources-review-2.md` (becomes `superseded` after this revision passes its challenge)
- Glossary and ADRs: none; ADR 0011 raw identity is `(source_item_id, source, content_type)`.

## Change summary

Make RSS chunk unit ids content-type-aware by hashing JSON-encoded `[contentType, itemId]` keys resolved from the feed config, keep lookup/filter/work/metadata/chunking unchanged, and add watermark plus podcast skip regression tests.

## Code touchpoints

- `apps/ingest/src/sources/rss-feeds-source.ts`:
  - Add a module helper near `hashUnitId`:
    ```ts
    function rssUnitIdentityKey(
      item: Record<string, unknown>,
      feeds: RssFeedConfig["feeds"],
    ): string {
      const feedKey = typeof item.feedKey === "string" ? item.feedKey : "";
      const contentType = feeds.find((feed) => feed.feedKey === feedKey)?.contentType ?? "";
      return JSON.stringify([contentType, String(item.itemId)]);
    }
    ```
  - In the `allUnits` chunk loop, replace the unit id with:
    ```ts
    id: hashUnitId(items.map((item) => rssUnitIdentityKey(item, deps.config.feeds)).join("|")),
    ```
    Keep `metadata: { items }`, `RSS_BATCH_SIZE = 25`, candidate filtering, lookup helpers, and `work()` unchanged.
  - Update source header comment to note unit ids include feed content type + item id while existing identities are filtered before batching.
- `apps/ingest/src/sources/rss-feeds-source.test.ts`:
  - Add helper:
    ```ts
    const chunkId = (contentType: string, itemIds: readonly string[]) =>
      hashUnitId(itemIds.map((id) => JSON.stringify([contentType, id])).join("|"));
    ```
  - Update expected unit ids in existing article-feed discovery tests: `item-new` -> `chunkId("article", ["item-new"])`; 25 new -> `chunkId("article", new25)`; 26 new -> first `chunkId("article", new26.slice(0, 25))`, second `chunkId("article", new26[25] ?? "")`.
  - Update the cross-content test ("discovers an item already stored under a different content type") to pass `lastRun` with watermark `processedIds: [hashUnitId("shared-item"), chunkId("article", ["shared-item"])]`, assert it emits one unit with id `chunkId("podcast", ["shared-item"])`, and assert that id differs from both watermark ids. Assert the unit item record has no `contentType` property.
  - Add a podcast skip test: podcast feed config, `existingItemIdsFor([["podcast", ["item-old"]]])`, `feedXml(["item-old", "item-new"])`; discovery returns one unit with id `chunkId("podcast", ["item-new"])` and `metadata.items` containing only `item-new`.

## Data and interface shapes

- Unit id remains a 64-character SHA-256 hex string (`hashUnitId` output). Input is `JSON.stringify([contentType, itemId])` per item joined by `"|"`; `contentType` comes from `deps.config.feeds` by item `feedKey`, fallback `""` if unknown.
- No changes to `ExistingRssItemIds` map, candidate records, `WorkUnit.metadata` (`{ items }`), RSS row shapes, `row_id`, `source`, or `content_type`.
- Old item-id-only watermark ids remain inert strings; new content-type-aware ids are accumulated normally.

## Test cases

1. **Article unit ids use content-type keys** (`rss-feeds-source.test.ts`): "emits only new items" and 25/26 chunking tests expect `chunkId("article", ...)` ids as defined above. Fails before implementation because current ids hash raw item ids only.
2. **Cross-content watermark does not suppress podcast unit** (`rss-feeds-source.test.ts`): podcast feed containing `shared-item` with `lastRun.watermark.processedIds = [hashUnitId("shared-item"), chunkId("article", ["shared-item"])]`; discovery emits one unit with id `chunkId("podcast", ["shared-item"])`, distinct from both watermark ids; metadata item contains no `contentType` property. Fails before implementation because current unit id `hashUnitId("shared-item")` is in `processedIds` and discovery returns zero units.
3. **Podcast existing identity is skipped** (`rss-feeds-source.test.ts`): podcast feed XML has `item-old` + `item-new`; `existingItemIdsFor([["podcast", ["item-old"]]])`; discovery returns one unit with only `item-new` and id `chunkId("podcast", ["item-new"])`. Regression guard for F2 (passes before implementation; guards against filter only skipping article content type).
4. **Existing RSS behavior remains green** (`rss-feeds-source.test.ts`): helper map/lookup error tests, tie test, article existing-item filter, 25/26 chunk sizes, lookup fail-closed, work article/podcast rows, one-append chunk, and legacy work compatibility all pass; no metadata `contentType` field appears.

## Verification commands

- `pnpm --filter @pokedojo/ingest exec vitest run src/sources/rss-feeds-source.test.ts`
- `pnpm --filter @pokedojo/ingest typecheck`
- `pnpm lint && pnpm typecheck && pnpm test`
- Original and prior specs' post-deploy production QA remains required after merge/deploy (paused Twitter, 16 tracked sources, RSS zero re-ingest, Limitless decklist backfill and second dispatch zero).

Expected: targeted RSS suite passes; lint 9/9; typecheck 11/11; test 11/11; post-deploy QA matches prior specs.

## Docs and generated updates

- After this revision passes its spec challenge, change only `docs/specs/2026-12-25-zero-output-sources-review-2.md` frontmatter `status: active` to `status: superseded` and link this revision from ticket #594. Do not rewrite prior spec bodies.
- Update RSS source header comment; no other docs/generated updates.

## Rollback and stop points

- Revert this review-3 commit independently; no row/schema/data migration. Legacy and content-type-aware unit ids become inert for watermarks, while existing-identity lookup still prevents reingesting already stored rows.
- Stop and return to planning if unit-id keying requires changing work metadata, feed configs, or framework watermark contracts beyond the specified source-local hash input.

## Open gaps

None.
