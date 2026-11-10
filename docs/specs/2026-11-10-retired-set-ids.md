# Technical Spec — Retired TCGdex set ids

**Date:** 2026-11-10 · **Status:** Approved · **Scope:** `packages/logic`, `packages/db`, `apps/ingest`, `scripts` (ops CLI), `docs`
**Related:** `docs/adr/0009-tcgdex-id-as-card-key.md`, `docs/specs/tcgdex-id-card-key.md`

## Problem Statement

The card projection has been frozen since **2026-09-20**. `transformer_runs/card-normalizer`
has failed every run since **2026-10-11** with:

```
Card normalizer pass failed: Live set code SIT:TG has no unique parent set: swsh12.5tg, swsh12tg
```

Consequences today:

- `lastWatermark` is stuck at `2026-09-16T23:50:55.300Z`; each run reads the
  5,000-row limit and writes nothing, so the watermark never advances.
- **20,758 card rows and 191 set rows** are queued behind that watermark.
- Delta Reign (`me06`, Live code `DLR`, released 2026-11-06) was ingested into
  `raw_items` on 2026-11-08 (141 cards + 1 set) but is absent from Firestore
  (`sets/me06` missing, 0 cards with `setId = me06`).

Root cause: TCGdex renamed four Trainer Gallery set ids upstream. Their old ids
still exist as Firestore docs and as entries in the committed set catalog, and
the new ids have no prefix relationship with the old ones, so ADR 0009's
parent-prefix rule cannot resolve the shared Live code:

| Live code | Old (in Firestore) | New (upstream) |
|-----------|--------------------|----------------|
| `BRS:TG`  | `swsh9.5tg`  | `swsh9tg`  |
| `ASR:TG`  | `swsh10.5tg` | `swsh10tg` |
| `LOR:TG`  | `swsh11.5tg` | `swsh11tg` |
| `SIT:TG`  | `swsh12.5tg` | `swsh12tg` |

Nothing in the system can express "this set id no longer exists upstream".
`sets` only ever grows, and `pnpm ops set-catalog` regenerates the catalog from
Firestore, so the stale ids are immortalised and the strict guard keeps firing.

## Goals

1. Unblock the card projector without weakening the duplicate-live-code guard.
2. Remove the four stale set docs and their 120 duplicate card docs.
3. Make retirement durable: a re-ingest from append-only `raw_items` must not
   resurrect the collision.
4. Keep deleting read-model documents a **deliberate, operator-named** action —
   never a silent delete driven by a network response.

## Non-goals

- Automatic reconciliation inside the card normalizer or the tcgdex source.
- Re-keying references: repo content has no reference to the four old ids
  (`card_functions` under them: 0; no kata/scenario/MDX mentions).
- Fixing the 5,000-row incremental limit; the drain is an operational repeat.

## Solution

### 1. A committed retirement allowlist — `packages/logic/src/set-catalog/retired-ids.ts`

```ts
export const RETIRED_SET_IDS: readonly string[] = ["swsh9.5tg", "swsh10.5tg", "swsh11.5tg", "swsh12.5tg"];
export function isRetiredSetId(tcgdexId: string): boolean;
```

This is the human-verified record that a tcgdex id is dead. It is the *only*
input that lets the catalog and the normalizer ignore a set, so an upstream
response can never silently shrink the read model. Adding an id is a reviewed
commit; the file documents how to confirm the replacement
(`/sets/<replacement>` shares `abbreviation.official`).

### 2. Catalog drops retired ids — `buildSetCatalog`

`buildSetCatalog` filters `RETIRED_SET_IDS` before indexing live codes. It
still fails loudly for any other live-code collision, so a rename that has not
been allowlisted surfaces as `DuplicateLiveCodeError` (the alarm), never as a
silently wrong resolution.

### 3. Normalizer skips retired rows — `normalizePass`

Set and card rows whose tcgdex id is retired are normalized (so malformed rows
still fail) and then skipped, with a skip count in the log. A full re-ingest
from `raw_items` therefore cannot recreate the duplicate docs or trip the guard.

### 4. `pnpm ops set-catalog`

Unchanged behaviour plus a report: it lists the retired ids still present in
Firestore and tells the operator to run `prune-retired-sets`. No network call to
TCGdex — the CI `Set Catalog Drift` job keeps comparing Firestore + coverage.

### 5. `pnpm ops prune-retired-sets`

- Loads Firestore `sets` through `SetCatalogQueries` (now carrying the document
  id) and the upstream TCGdex set list (retry 4×).
- Builds a retirement plan: a local set whose **tcgdex id** is absent upstream,
  paired with the unique upstream set of the same (case/space-normalized) name.
  Output sorted by set id and annotated with its printed card count.
- **Dry run by default.** `--confirm` requires one `--set <tcgdexId>` per target;
  an unknown id aborts instead of guessing.
- **Verifies the rename**: for each selection, fetches
  `/v2/en/sets/<successor>` and requires `abbreviation.official` to equal the
  retiree's Live code. Unverified selections require `--force`.
- Refuses to prune more than 10 sets in one run.
- Deletes every `cards` doc with `setId == <retired id>` (batched, 450/write) and
  the `sets/<docId>` document; a missing set doc is reported, not treated as an
  error, so a partial run is safe to repeat.

### 6. Errors (defined before logic)

```ts
class UpstreamSetsError extends Data.TaggedError("UpstreamSetsError")<{ cause: unknown; source: string }>;
class PruneBlockedError extends Data.TaggedError("PruneBlockedError")<{ reason: string }>;
class PruneWriteError extends Data.TaggedError("PruneWriteError")<{ cause: unknown; setId: string }>;
```

### 7. Docs

ADR 0009 gains an amendment: retirements are a committed allowlist, pruning is
operator-driven, and card ids move when a set is renamed.

## Rollout (after merge)

1. `pnpm ops prune-retired-sets` — confirm exactly four ids, all verified.
2. `pnpm ops prune-retired-sets --confirm --set swsh9.5tg --set swsh10.5tg --set swsh11.5tg --set swsh12.5tg`.
3. Trigger `card-normalizer` until the backlog drains (5,000 rows per run,
   ~21k rows ⇒ about five sequential runs).
4. `pnpm ops set-catalog` and commit — adds Delta Reign and the four renamed
   Trainer Gallery sets.
5. Verify `sets/me06` (`liveCode: DLR`) and `cards/me06-001`.

## Verification

- `pnpm --filter @pokedojo/logic test` — allowlist, planner, catalog filter.
- `pnpm --filter @pokedojo/ingest test -- pass-normalize` — retired rows skipped,
  replacement not treated as a collision.
- `pnpm --filter @pokedojo/db test -- set-catalog` — `SetDoc.id`.
- `pnpm lint && pnpm typecheck && pnpm test`.
- `pnpm ops prune-retired-sets` (dry run) lists exactly the four ids, verified.
- After rollout: `pnpm ops cards "Heracross"` and a Firestore read of `sets/me06`.

## Risks

- **Catalog gap.** Until the re-projection finishes, `BRS:TG`…`SIT:TG` are absent
  from `SET_CATALOG`, so live-code image/href resolution for those four codes
  degrades. The replacements are already in `raw_items`, so the gap closes with
  the drain.
- **Deleted old cards.** No repo content references the old ids and
  `card_functions` is empty for all four; the replacement sets are re-projected
  from `raw_items`.
- **Prune is destructive by design.** Guarded by dry run, per-id selection,
  live-code verification, and the 10-set ceiling.
