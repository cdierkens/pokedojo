# Card Data Integrity — padding-duplicate docIds, empty setName, coverage gaps

**Status:** Draft (evidence-backed diagnosis, scoped into tickets)
**Date:** 2026-08-23

## Problem

The card read model (`cards` collection, fed by `tcgdex` → `card-normalizer`)
has three data-integrity defects, observed live on 2026-08-23:

1. **Padding-duplicate docIds.** The same card is stored under two docIds that
   differ only in zero-padding: `MEP-066` vs `MEP-66` (Tyrantrum, "MEP Black
   Star Promos") and `TEF-060` vs `TEF-60` (Temporal Forces). The normalizer
   builds `docId: `${liveCode}-${localId}`` (`pass-normalize.ts:207`) from
   TCGdex `localId` verbatim, so inconsistent source padding yields two docs for
   one physical card. This is the "multiple printings" surface bug: function
   search returns the same name repeatedly, and ranking/legality/dedup logic
   treats them as distinct cards.
2. **Empty `setName`.** Some cards carry `setName: ""` (observed on the unpadded
   `MEP-66`, and on Reg-I cards like "Volcanion" and "Vulpix"). Empty set names
   break display and the `keepLatestPerName` tie-break (which falls back to
   `setName`).
3. **Coverage gap — "Mega Excadrill ex" absent.** The pool has 40 Mega ex names
   (Mega Lucario ex ×17, Mega Charizard X ex ×14, …) but no "Mega Excadrill ex".
   This is a set-sync gap, not a retrieval bug; the newest set(s) are either not
   ingested or ingested incompletely.

## Root-cause framing (confirmed against code)

- **Padding:** the card normalizer builds `docId` from `localId` verbatim and
  ignores the set's `paddingWidth`. `paddingWidth` is stored on the *set* doc
  (`pass-normalize.ts:256`) but is never threaded into card normalization — card
  rows are normalized independently (`pass-normalize.ts:280-285`) with no
  set→paddingWidth lookup. Fix: pad `localId` to the set's `paddingWidth`
  (default 3) before building `docId`; the source of `paddingWidth` for card
  rows (thread from set rows vs. a set map built in the pass) is the key
  implementation decision.
- **Empty `setName`:** `normalizeCard` fails only on `undefined` setName
  (`pass-normalize.ts:188`); the empty string `""` passes through and is written.
  Fix: fail loudly (`IncompleteMetadataError`) on empty/blank `setName` too.
- **Coverage:** compare ingested set codes/names against the authoritative
  TCGdex set list for the current format; identify which sets are missing.

## Changes

### 1. Normalizer — `apps/ingest/src/transform/card-normalizer/pass-normalize.ts`

- Normalize `docId` to the set's `paddingWidth`: `docId: `${liveCode}-${padStart(localId, paddingWidth)}``
  where `paddingWidth` comes from the set metadata (default 3). A card's
  `paddingWidth` must be sourced from its set before this line runs.
- Do **not** silently write `setName: ""` — if `setName` is empty/undefined for a
  card, fail loudly (`IncompleteMetadataError`) so the gap is visible, not
  hidden as a blank string (per the repo's "no silent defaults" rule).

### 2. Dedup existing Firestore duplicates (one-off script)

`apps/ingest/src/scripts/dedupe-card-docids.ts`: scan `cards` for docIds whose
`localId` is shorter than the set's `paddingWidth`, and:
- if a correctly-padded docId already exists for the same `name`+`liveCode`,
  delete the short-padded doc;
- else rewrite the doc under the padded docId (delete + set).

Resumable, dry-run flag, logs every moved/deleted doc.

### 3. Set metadata — `sets` projection

Confirm `paddingWidth` is present on card rows (not only set rows). If absent,
thread it from the set row into card normalization.

### 4. Coverage investigation — newest set(s)

Audit `pnpm ops cards` + BigQuery `raw_items` against TCGdex set list; identify
missing sets and backfill via `pnpm ops trigger` (full range). This is the fix
for "Mega Excadrill ex".

## Testing

- `pass-normalize`: `localId: "66"` + `paddingWidth: 3` → docId `"MEP-066"`;
  empty `setName` → `IncompleteMetadataError`.
- `dedupe-card-docids`: fixture of two padding-duplicate docs → padded doc kept,
  short doc deleted; dry-run writes nothing.
- Regression: `pnpm ops cards --id MEP-66` and `MEP-066` resolve to one card.

## Out of scope

- Function-search ranking/dedup — handled by `2026-08-22-card-function-search-repair.md`
  (§2c `keepLatestPerName`); this spec only fixes the *source* duplicates.
- Read-model projection of `image`/`rarity` — `2026-08-18-card-read-model-completeness.md`.
