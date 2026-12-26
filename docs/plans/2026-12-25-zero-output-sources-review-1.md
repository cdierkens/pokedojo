---
title: Resolve remaining zero-output ingest sources (review 1 plan amendment)
status: active
date: 2026-12-25
Supersedes: docs/plans/2026-12-25-zero-output-sources.md
---

# Resolve remaining zero-output ingest sources (review 1 plan amendment)

## Ticket

- Issue: [#594](https://github.com/cdierkens/pokedojo/issues/594) "fix(ingest): resolve remaining zero-output sources".
- Prior plan: `docs/plans/2026-12-25-zero-output-sources.md` (approved; remains in force except for the deltas below).
- Review escalation: `docs/reports/review-change-594-round-3.report.json` (third review round hit fix-loop cap with F1/F2 low/fix findings). Human answered "Continue fix cycle (Recommended)" on 2026-12-25, authorizing this plan amendment.
- Problem: review round 3 found RSS unit ids still derive from item ids alone. The lookup/filter fix keys raw-item identity by `(source_item_id, "rss", content_type)`, but the unit id used for watermark dedupe and `dedupeUnits` does not include content type. The same item id (or same chunk item id sequence) under a different content type can be suppressed by a previous article/podcast watermark, so it is never written under its missing target identity. Also no discovery test asserts an existing podcast item is skipped.
- Intended outcome: RSS unit ids include content type and item id so distinct content-type identities produce distinct unit ids; existing-identity filtering still prevents re-ingest; legacy item-only watermark hashes remain inert; a podcast-existing skip regression test is added.
- Done criteria:
  - RSS unit id formula is deterministic 64-hex SHA-256 over content-type-prefixed item identities, e.g. `hashUnitId(items.map((it) => JSON.stringify([contentType, String(it.itemId)])).join("|"))`.
  - A watermark containing either the legacy item-only hash or the article-specific new unit id does not suppress the same item id emitted for a podcast feed; the emitted unit id differs by content type.
  - Discovery skips an item already present under the same podcast content type and emits only new podcast items.
  - Work metadata/items, chunking, row shape, `row_id`, existing-identity lookup, health policies, Twitter, Limitless paths, lint/typecheck/test, and fresh review pass.
- Worktree: branch `fix/zero-output-sources`, path `.worktrees/fix-zero-output-sources`.

## Scope and non-goals

In scope:

- Change RSS unit id input to pair each item's feed content type with its item id while keeping `work()` metadata, chunk size 25, row identity, and lookup semantics unchanged.
- Update RSS tests for the new unit id formula; add a watermark cross-content-type regression test and a podcast-existing skip regression test.
- Revise the active spec to `docs/specs/2026-12-25-zero-output-sources-review-3.md` superseding review-2, then implement the fix and run a fresh review round.

Non-goals:

- Changing raw-item identity, `source_item_id`, `content_type`, `row_id`, row shapes, `work()` metadata `items`, feed configs, health policies, Twitter, Limitless, BigQuery queries, or data migration.
- Adding per-item units or changing 25-item chunk batching.
- Clearing or rewriting existing watermarks.

## Behavior and systems model

- **Existing-identity filter:** unchanged from review-2: `ExistingRssItemIds = ReadonlyMap<string, ReadonlySet<string>>`, lookup maps latest `rss` rows by `content_type` to `source_item_id`, and discovery resolves each candidate's feed by `feedKey` and skips only when `existingItemIds.get(feed.contentType)?.has(itemId)` is true.
- **New unit id:** for each chunk of new candidates, compute `hashUnitId(identityKeys.join("|"))` where each key is `JSON.stringify([feed.contentType, String(item.itemId)])` resolved from `deps.config.feeds` by the candidate's `feedKey` (fallback `""` content type if feedKey unknown so work's existing unknown-feed failure still occurs). `hashUnitId` remains SHA-256 hex of the joined string. Same content type and item ids produce the same unit id; different content types produce different unit ids; old item-only hashes become inert because they cannot equal the new keyed hash.
- **Watermark behavior:** `createWatermarkedSource` continues to drop units whose id is in previous `processedIds` and accumulates succeeded ids. A previously succeeded article unit id (new formula) does not match the podcast unit id for the same item; a legacy item-only watermark hash also does not match. `dedupeUnits` collapses chunks only when both content-type/item-id lists match.
- **Work path:** unchanged. Chunk metadata `{ items }`, row fields, `row_id`, and append batching are untouched. Existing identity lookup still prevents re-ingesting rows already written under the same `(content_type, source_item_id)`.

## Approach and tradeoffs

Chosen approach: extend the RSS unit id hash input from bare item ids to JSON-encoded `[contentType, itemId]` pairs resolved from the configured feed. JSON encoding avoids delimiter collisions when item ids contain separators. This aligns unit/watermark identity with raw-item identity without changing stored row shape or metadata.

Tradeoffs and consequences:

- Old watermark ids (item-only hashes from earlier versions) remain inert; existing identity lookup filters all already-ingested rows, so the first run after deploy emits no old items and does not re-ingest feed history.
- Chunk ids for the same new item ids differ between article and podcast feeds, which is the intended identity distinction. Watermark accumulates succeeded ids as usual.
- Computing feed content type during chunk construction requires a config lookup by `feedKey` (same config already used by work and filter), small linear scan over 3 feeds.

Rejected alternatives:

- Add `contentType` to candidate metadata/items: rejected because metadata is emitted verbatim into WorkUnit items and would change dispatched metadata.
- Hash only `feedKey` with item ids: rejected because feed key can stay the same while contentType changes; content type is the raw-item identity axis.
- Use per-item units: previously rejected for task/write amplification and chunk batching; content-type-aware chunk hash fixes the identity gap without changing batching.
- Rewrite watermarks: rejected; old hashes are inert and existing identity lookup protects against reprocessing.

## Decisions

Settled with the human:

- Continue the fix cycle after review round 3 hit the fix-loop cap with low/fix findings F1/F2 (human, 2026-12-25).
- Keep existing plan scope except the RSS unit id formula and additional regression tests.

Recorded by the agent (routine/reversible):

- Unit id key uses `JSON.stringify([contentType, itemId])` joined by `"|"` into existing `hashUnitId`.
- Resolve candidate feed content type from `deps.config.feeds` by `feedKey` at chunking time, leaving candidate and WorkUnit metadata unchanged.
- Regression tests cover legacy and article-new watermarks against a podcast item, and podcast-existing skip filtering.

## Repo facts

- `apps/ingest/src/sources/rss-feeds-source.ts:191-193` currently computes `hashUnitId(items.map((it) => String(it.itemId)).join("|"))` with no content type.
- `apps/ingest/src/sources/rss-feeds-source.ts:169-187` has content-type-aware lookup filter; `work()` writes `content_type: feed.contentType` and `source: RSS_ITEM_IDENTITY.source`.
- `packages/ingest-framework/src/watermarked-source.ts:150-159` filters units against previous watermark processedIds then calls `dedupeUnits` by unit id.
- `docs/reports/review-change-594-round-3.report.json`: F1 low/fix merged from architecture/tests/security; F2 low/fix missing podcast skip test; fix-loop-cap escalation.
- `apps/ingest/src/sources/rss-feeds-source.test.ts`: existing expected unit ids use `hashUnitId(itemIds.join("|"))`; cross-content test uses `lastRun: null` and asserts item-only id.
- `docs/specs/2026-12-25-zero-output-sources-review-2.md` is active and states unit ids/metadata unchanged; this amendment supersedes that unit-id constraint via review-3 spec.
- `docs/plans/2026-12-25-zero-output-sources.md:64,116` states unit id hashes new item ids; this amendment updates that behavior.

## Planning lenses

- **Lenses:** data (triggers: RSS raw-item identity/watermark behavior in `rss-feeds-source.ts` and `packages/ingest-framework/src/watermarked-source.ts`; no UI/API/skill surface changes).
- **Reused pieces:** `hashUnitId` in `apps/ingest/src/sources/rss-feeds-source.ts`; `RSS_ITEM_IDENTITY` content type union and `deps.config.feeds`; `createWatermarkedSource`/`dedupeUnits` in `packages/ingest-framework/src/watermarked-source.ts`; existing `rss-feeds-source.test.ts` helpers `hashUnitId`, `feedXml`, `existingItemIdsFor`, `clientQuerying`.
- **Missing shared pieces:** None. Keep the unit id derivation local to the RSS source; no shared framework or schema change needed.

## Slices

### Slice 1: Content-type-aware RSS unit ids and regression coverage

- **Value:** RSS identity filtering, watermark dedupe, and `dedupeUnits` agree on `(content_type, source_item_id)`, so cross-content-type items/chunks are not silently suppressed.
- **Scope:** Update `discoverItems` chunk id computation to hash `JSON.stringify([feed.contentType, String(item.itemId)])` pairs resolved by `feedKey`; keep filter, chunking, metadata, `work()` unchanged. Update expected ids in existing RSS tests via a test helper; add watermark regression tests and podcast-existing skip test.
- **Behavior and failure paths:** Same content type/item list gives same unit id; different content type gives distinct id; legacy item-only watermark does not suppress; article-specific new watermark does not suppress podcast item; existing podcast identity skips old podcast item and emits new; lookup failure still fails closed; malformed unknown feedKey falls back to empty content type and reaches existing work unknown-feed failure path.
- **Acceptance criteria:**
  - Cross-content test passes `lastRun.watermark.processedIds` containing both `hashUnitId("shared-item")` and `hashUnitId(JSON.stringify(["article","shared-item"]))`; podcast feed emits one unit with id `hashUnitId(JSON.stringify(["podcast","shared-item"]))`, distinct from both.
  - New podcast-skip test: podcast feed config, `existingItemIdsFor([["podcast", ["item-old"]]])`, feed XML contains `item-old` + `item-new`; discovery emits one unit with only `item-new` and id `hashUnitId(JSON.stringify(["podcast","item-new"]))`.
  - Existing article filter/chunk tests use expected ids computed as `hashUnitId(itemIds.map(id => JSON.stringify(["article", id])).join("|"))`; 25/26 chunk sizes remain `[25, 1]`.
  - Work metadata items unchanged (no contentType field); all other tests and repo checks pass.
- **Verification:** `pnpm --filter @pokedojo/ingest exec vitest run src/sources/rss-feeds-source.test.ts`; `pnpm --filter @pokedojo/ingest typecheck`; `pnpm lint && pnpm typecheck && pnpm test`.
- **Docs updates:** Review-3 spec supersedes review-2 after challenge pass; source comment notes content-type-aware unit id hash.
- **Depends on:** None.
- **Rollback or stop:** Revert Slice 1 independently; old/new unit ids become inert for watermark but existing-identity lookup still prevents re-ingest. Stop if formula requires metadata or framework changes outside spec.

## Risks and stop points

- **Legacy watermark ids:** Old item-only hashes are inert; existing identities filter current feed items so no re-ingest on first deploy. Verify helper query/identity tests and production RSS run returns zero.
- **Config ambiguity:** If two feeds share a `feedKey`, config lookup returns first; current config feed keys are unique. Unknown feedKey preserves work failure path. Stop if config validation is needed.
- **Cross-content collision:** Content type is included with JSON encoding; item IDs with separators remain unambiguous.
- **Fix-loop cap:** This is the fourth review round after human-approved extra cycle; stop and escalate again if required review finds another block/fix finding rather than silently continuing.

## Open questions

None.
