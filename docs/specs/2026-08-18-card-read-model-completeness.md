# Card Read-Model Completeness (evolveFrom, weaknesses, suffix, trainerType, energyType, dexId)

**Status:** Draft
**Date:** 2026-08-18

## Problem

Our authoritative card lookup (`pnpm ops cards` → Firestore `cards`, fed by
`tcgdex` source → `card-normalizer`) stores only a subset of the card data
TCGdex provides. Audited across every card kind (Pokémon ex, V/VSTAR, Radiant,
Stage 1, Supporter/Item/Stadium, Basic + Special energy):

| TCGdex field | Kind | We store? | Value |
|---|---|---|---|
| `evolveFrom` | Pokémon (evolution) | ❌ dropped at source | evolution line ("Croconaw") |
| `weaknesses` | Pokémon | ⚠️ in BQ, dropped by normalizer | `[{type,value}]` ("Lightning ×2") |
| `suffix` | rule-box Pokémon | ❌ | "ex", "V", "VSTAR", … |
| `trainerType` | Trainer | ❌ | "Supporter" / "Item" / "Stadium" / "Tool" |
| `energyType` | Energy | ❌ | "Normal" (basic) / "Special" |
| `dexId` | Pokémon | ❌ | national dex number(s) for evolution-line grouping |
| `legal` | all | ⚠️ in BQ, dropped by normalizer | deliberately NOT projected — project derives legality from `regulationMark` |
| `subtypes` | — | ✅ stored | null in TCGdex for SV-era |

Verified: `ASC-274` (Mega Feraligatr ex) has `evolveFrom: "Croconaw"`,
`weaknesses: [Lightning ×2]`, `suffix: "ex"`; `pnpm ops cards` returns none of
them. Trainers carry `trainerType` we don't store (no Supporter/Item distinction
exists anywhere in the read model today).

**Rule-box note:** `suffix` is the cleanest rule-box marker for ex/V/VSTAR.
Radiant Pokémon carry no `suffix` (identifiable via name + `rarity:
"Radiant Rare"`, which we already store). `rules` (rule-box *text*) is null from
TCGdex and remains out of scope.

## Changes

### 1. Source — `apps/ingest/src/sources/tcgdex-card-source.ts`

- Add to `TcgdexCardFull`: `evolveFrom`, `suffix`, `trainerType`, `energyType`,
  `dexId` (all optional). (`weaknesses` already declared.)
- Add to `semanticFields`: `evolveFrom`, `suffix`, `trainerType`, `energyType`,
  `dexId`, each `?? null`.

### 2. Normalizer — `apps/ingest/src/transform/card-normalizer/pass-normalize.ts`

- Add to `NormalizedCardDoc` (all `null | …`):
  `evolveFrom: null | string`, `weaknesses: null | unknown[]`,
  `suffix: null | string`, `trainerType: null | string`,
  `energyType: null | string`, `dexId: null | number[]`.
- Add to `normalizeCard` return, using the existing `getString` /
  `Array.isArray` helpers (dexId: `Array.isArray(meta.dexId) ? meta.dexId.filter(n => typeof n === "number") : null`).

### 3. Read model — `packages/db/src/queries/card-search.ts`

- Add to `CardSearchResult`: `evolveFrom`, `suffix`, `trainerType`,
  `energyType`, `dexId` (null | typed), `weaknesses` already present.

### 4. Read decode — `packages/db/src/queries/card-search-firestore.ts`

- Add the five new fields to `docToResult`.

### 5. CardRepository — `packages/logic/src/card-registry/types.ts` + `packages/db/src/queries/card-repository-firestore.ts`

- `ResolvedCard`: add optional `evolveFrom`, `weaknesses` (`{type?,value?}[]`),
  `suffix`, `trainerType`, `energyType`, `dexId`.
- Project them in `getCard`, `getCardsByName`, `getStandardPrintsByName`.

### 6. CLI — `scripts/commands/cards.ts`

- `formatCard`: render `evolveFrom` ("Evolves from: Croconaw"), `suffix`
  (fold into the kind line), `trainerType`/`energyType` (fold into category),
  `dexId` (omit from default view; show with `--all`). Weaknesses already
  rendered.

## Backfill

All six fields are absent from existing Firestore docs, and four
(`evolveFrom`, `suffix`, `trainerType`, `energyType`, `dexId`) are also absent
from BQ. Backfill requires, in order:

1. Full `tcgdex` re-sync (writes new fields into `raw_items`; the changed
   `stableContentHash` drives it).
2. Full `card-normalizer` run (projects into Firestore).

Mechanism: `pnpm ops trigger` with full/backfill range (see
`triggering-ingest-runs` skill). `weaknesses` alone would only need step 2, but
the combined fix needs both.

## Testing

- `tcgdex-card-source.test.ts`: fixtures include new fields; assert flow into BQ row.
- `pass-normalize`: new fields pass through, `null` when absent; dexId filters non-numbers.
- `card-search-firestore` `docToResult`: fields present / null.
- `cards.ts` `formatCard`: evolveFrom + trainerType/energyType render.
- `card-repository-firestore`: projection returns new fields.
- Find and update any `CardSearchResult` / `ResolvedCard` literal constructors in tests.

## Out of scope

- Rule-box *text* (`rules`) — TCGdex doesn't provide it.
- `illustrator`, `description` (flavor), `updated`, `variants`, `pricing` — low value.
- `legal` — project derives legality from `regulationMark`; not projected by design.
- `subtypes` — already stored; null in TCGdex.
