# Technical Spec — Auto-discovering Limitless matchup archetypes

**Date:** 2026-11-11 · **Status:** Approved · **Scope:** `apps/ingest/src/sources`, `infra/ingest.ts`, docs
**Related:** `docs/specs/2026-08-10-matchup-dossier.md`, `agent-patterns/ingest-architecture.md`

## Problem Statement

`pnpm ops status` reports `limitless-matchups` as **stale**. It has no Cloud
Scheduler job, and its `discover` phase hard-fails unless the trigger supplies
`params.archetypes`:

```
DiscoverError: limitless-matchups requires params.archetypes to contain at
least one archetype slug
```

`pnpm ops trigger limitless-matchups` sends `params: {}`, so even the manual
path can never produce a run. Meanwhile the source is health-tracked
(`TRACKED_INGEST_SOURCES`) and its output feeds the matchup dossier
(`matchup_baselines` → deck dashboard), so the stale signal is noise masking a
real gap: baselines only refresh when someone hand-builds a slug list.

The original design (`docs/specs/2026-08-10-matchup-dossier.md` §4) called for
scraping "only archetypes present in `archetype_profiles` (bounded)". It never
landed. The live site is a better source of truth: `play.limitlesstcg.com/decks`
lists every current archetype with a `/decks/<slug>/matchups` link.

## Goals

1. `discover` works with no params: read the archetype slugs off the Limitless
   deck index instead of requiring a hand-maintained list.
2. Keep `params.archetypes` as an explicit override for scoped backfills, and
   fail loudly when it is supplied but empty/invalid (no silent full scrape).
3. Schedule the source so it never goes stale again.
4. Pin the index-parsing contract with unit tests.

## Non-goals

- Changing row identity (`limitless:matchups:{archetype}`) or the
  `matchup_baseline` transform.
- Populating `format_window` or adding per-format query params (the index
  default and the explicit `format=standard` page are byte-identical today).
- Reworking the shared 48h stale threshold in `packages/ingest-framework`.

## Solution

### 1. `apps/ingest/src/sources/limitless-matchup-source.ts`

- `DECK_INDEX_URL = "https://play.limitlesstcg.com/decks"`.
- `parseArchetypeIndex(html)` — cheerio parse of every
  `a[href^='/decks/'][href*='/matchups']`, extracting the slug from
  `/decks/<slug>/matchups` and de-duplicating in DOM order.
- `discover`:
  - `params.archetypes` present → use it; if it yields no usable slug, fail
    with a `DiscoverError` naming the bad param.
  - absent → fetch the index (`Effect.tryPromise`, 15s timeout, PokeDojo UA);
    non-2xx, read failure, or zero parsed slugs all fail with `DiscoverError`.
    A silent zero-unit run would look healthy while writing nothing.
  - `dedupeUnits` still guards the configured list.
- `work` is unchanged: one fetch per slug, one `row_id` per archetype.

### 2. `infra/ingest.ts`

Add `limitless-matchups-daily` (`pokedojo-limitless-matchups-daily`) at
`30 11 * * *` UTC, dispatching `{ source: "limitless-matchups", params: {} }`.
Daily, not weekly: the health classifier marks any source with no run in 48h
as stale, and a weekly cadence would flap stale five days out of seven. One
hundred-odd polite fetches per day sits well inside the Limitless queue's
2/sec budget.

### 3. Tests

`apps/ingest/src/sources/limitless-matchup-source.test.ts`:

- auto-discovery parses the index, de-dupes, and skips `?format=…` suffixes;
- explicit `params.archetypes` short-circuits the index fetch;
- an explicit empty/invalid list fails;
- index fetch failure and empty index fail with `DiscoverError`.

### 4. Docs

- `agent-patterns/ingest-architecture.md` and `docs/agents/data-sources.md`
  gain the `limitless-matchups` row.
- `.agents/skills/triggering-ingest-runs/SKILL.md` lists the source and its
  optional `params.archetypes`.

## Verification

- `pnpm --filter @pokedojo/ingest test -- limitless-matchup`
- `pnpm --filter @pokedojo/ingest lint && pnpm --filter @pokedojo/ingest typecheck`
- Root `pnpm lint && pnpm typecheck`
- Live check: parse the real deck index and confirm a non-zero archetype count.
- After deploy: `pnpm ops status` shows `limitless-matchups` healthy, and
  `pnpm ops trigger limitless-matchups` dispatches a run without params.
