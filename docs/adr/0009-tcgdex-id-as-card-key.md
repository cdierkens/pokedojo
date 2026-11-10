# ADR 0009: TCGdex id as the Firestore key for cards and sets

**Status:** accepted
**Reverses:** the direction of #326 (dedupe toward `{liveCode}-{localId}` doc ids)

## Context

`cards` and `sets` were keyed by TCG Live set code (`SSP-076`, `SSP`) because a
decklist ref `{setCode, collectorNumber}` could be turned into a doc id with no
lookup. The 30th Anniversary release broke the assumption that a live code
identifies one set: TCGdex reports `abbreviation.official = "30C"` for both
`30th` (128 official cards) and `30th-c` (Classic Collection, `official: 0`,
localIds `001…030`). The normalizer silently overwrote `sets/30C` and
`cards/30C-001…030` on every run. Live itself never collides — companion
cards carry prefixed numbers (`CEL CC1`) — so the collision is an upstream
data-quality issue, but the key must not depend on upstream getting it right.
The image bucket (`{tcgdexId}/{pad3}.jpg`) and replay/scenario `cardId`s
already use TCGdex ids.

## Decision

- `sets/{tcgdexId}` (e.g. `sv08`, `30th-c`); `cards/{tcgdexId}-{localId}`
  (e.g. `sv08-076`, `30th-c-001`). `liveCode` becomes a field on the set doc.
- Live refs resolve through a live Firestore query
  `sets.where(liveCode ==)`, so new sets work without a deploy. When several
  sets share a code, the **parent-prefix rule** picks the addressable one:
  the unique set whose `tcgdexId` is a prefix of every other candidate
  (`30th` over `30th-c`, `cel25` over `cel25cc`). Companion collections are
  named under their parent by TCGdex, and their cards carry prefixed Live
  numbers (`CEL CC1`), so they are never addressed by the bare code. No unique
  parent is `AmbiguousLiveCodeError` at read time and `DuplicateLiveCodeError`
  in the normalizer and catalog build — we surface upstream errors rather
  than rank candidates at read time.
- `cardCount` is **not** a Live-addressability signal: TCGdex reports
  `official: 0` for promo sets (`mep`, 89 playable cards) and `25` for
  `cel25cc`, which Live does not address by `CEL`.
- Two-phase migration: derive `old → new` from each doc's `setId`/`localId`;
  **copy** creates missing new-keyed `cards`, `sets`, `card_functions`,
  `card_roles` and re-keys the embeddings blob while old docs remain (both
  reader generations work); deploy readers; then **`--delete-old`** removes
  old-keyed docs whose twin exists. Each phase is idempotent and retryable.
  Readers carry no permanent dual-key logic; the only concession is that the
  live-code set lookup collapses two docs with the same `tcgdexId` into one.

## Considered options

- **Composite `{liveCode}-{tcgdexId}-{localId}`** — still needs the set
  lookup and bakes a mutable code into the key.
- **Manual override table for collisions (`30C-C`)** — invents codes Live
  does not use; a maintenance chore for every future companion set.
- **Read-time tiebreak (prefer `cardCount > 0`, then lexical)** — rejected:
  Live refs are unique by design, so multiple matches is an error, not a
  ranking problem.
- **Exclude `cardCount === 0` sets from the live index** — rejected after
  implementation: it dropped `mep` (promos, `official: 0`) and would have
  kept `cel25cc` (`official: 25`). The count measures printed cards, not
  Live numbering.
- **Explicit companion denylist** — a maintenance chore for every future
  companion set; the prefix rule needs no upkeep.
- **Permanent dual-key readers** (accept both key shapes forever) — rejected;
  the short copy→delete window above is the only overlap, and old docs are
  removed once readers are deployed.

## Consequences

- Set ids may contain `-` and `.`; nothing may split a card doc id on the
  first `-`. Card docs carry `setId` and `localId` fields for that reason.
- Classic Collection cards are browsable by TCGdex id but unreachable from a
  Live ref until TCGdex normalizes `30th-c` (they already are today).
- `refKeyFromDocId` is replaced by field reads; `card_functions.cardId` and
  `card_roles` ids change format.

## Amendment — upstream set-id renames (2026-11-10)

TCGdex renames set ids. On 2026-10-02 it moved the four Trainer Gallery sets
(`swsh9.5tg` → `swsh9tg`, `swsh10.5tg` → `swsh10tg`, `swsh11.5tg` → `swsh11tg`,
`swsh12.5tg` → `swsh12tg`) and stopped serving the old ids. The old Firestore
docs kept claiming the same Live code with no prefix relationship, so the
prefix rule could not resolve them and the card normalizer aborted every run
from 2026-10-11 onward (`DuplicateLiveCodeError`, watermark frozen).

`sets` is append-only, so a rename leaves a duplicate that only upstream can
identify. The model therefore gains one explicitly derived state:

- `RETIRED_SET_IDS` (`packages/logic/src/set-catalog/retired-ids.ts`) is the
  committed, human-verified allowlist of ids TCGdex stopped serving.
  `pnpm ops set-catalog` and the card normalizer ignore those ids, so a rename
  never resolves silently and a re-ingest cannot resurrect the duplicate — the
  guard still fails loudly for any collision that is not on the list.
- `pnpm ops prune-retired-sets --confirm --set <id>` deletes the stale
  `sets/{id}` and its `cards` (via `setId`). It requires the replacement to be
  served upstream under the same Live code unless `--force`, and it never runs
  from a scheduled job: an upstream rename is a reviewable event, not a signal a
  pipeline may act on silently.

The replacement set is re-projected from `raw_items` under its new id, so card
documents move ids. References held outside Firestore (katas, scenarios,
bookmarks) to a renamed set's card ids need re-pointing when that set is used.

