# Card Image CDN (self-hosted)

Card images are served from our own GCS bucket behind **Media CDN** (no load
balancer). The third-party TCGdex CDN (`assets.tcgdex.net`) is no longer used at
serve time.

- CDN host: `https://cdn.pokedojo.pro`
- Origin bucket: `pokemon-496719-card-images` (private; Media CDN fill SA reads it)
- Base constant: `CARD_IMAGE_CDN_BASE` in `packages/logic/src/card-image/url.ts`

## Object key scheme

Every card image lives at:

```
{tcgdexId}/{pad(localId, 3)}.jpg
```

- `tcgdexId` = the card's `setId` field (e.g. `sv08`, `me02.5`, `sv03.5`).
- `localId` = the card's collector number, zero-padded to 3 for numeric ids
  (`76` → `076`); non-numeric ids (`TG017`, `SV001`) are left verbatim.

Example: Surging Sparks #076 → `https://cdn.pokedojo.pro/sv08/076.jpg`.

Runtime URL construction is pure: `cardImageUrl(setId, localId)` in
`packages/logic/src/card-image/`. It is used by:

- `packages/db/src/queries/card-search-firestore.ts` (`resolveCardImage`) — card
  search / card detail / related prints.
- `apps/web/app/features/scenario-player/Card.tsx` (`getCardImageUrl`, via
  `parseTcgdexCardId`) — scenario player and replay boards.

## Scope

Only the current-Standard (H-on) sets are self-hosted: the `sv` + `me` eras
(26 sets). Legacy sets (pre-Scarlet-&-Violet) are intentionally not served.

The source dataset lives in `docs/assets/images/` (gitignored; NOT in the repo).
Modern folders use a `tcgdexId`-derived on-disk code with a 4-row override table
in `packages/logic/src/card-image/on-disk.ts`:

| tcgdexId | on-disk code |
|---|---|
| `svp` | `svbsp` |
| `mep` | `mebsp` |
| `sv10.5b` | `zsv10-5` |
| `sv10.5w` | `rsv10-5` |

## Re-running the reorg + coverage gate

The reorg script walks the source tree, maps each modern file via
`parseSourceFile`, copies it to the canonical tree, and reconciles against
Firestore `cards`:

```bash
# From the primary checkout (which owns docs/assets/images):
pnpm --filter @pokedojo/ingest exec tsx \
  .worktrees/<branch>/apps/ingest/src/scripts/reorg-card-images.ts \
  --source docs/assets/images \
  --out docs/assets/images-canonical
```

Review `docs/assets/images-canonical/coverage.json`: `cardsMissingImage` should
only contain genuine dataset gaps (currently MEP/SVE/SVP promos not present on
disk); `sourceFilesUnmatched`/orphans should be 0.

## Uploading to GCS

```bash
gsutil -m rsync -r -d docs/assets/images-canonical \
  gs://pokemon-496719-card-images/ \
  -h "Cache-Control:public,max-age=31536000,immutable"
```

Images are immutable; the CDN caches with `FORCE_CACHE_ALL` and a 1-year TTL.

## Adding a new Standard set

1. Drop the set's images into `docs/assets/images/<folder>/` using the modern
   `{code}_en_{number}(_std|-N)?.jpg` naming (or a folder listed in
   `FOLDER_TO_TCGDEX_ID`).
2. Add/confirm the folder→tcgdexId entry in
   `packages/logic/src/card-image/on-disk.ts`.
3. Run the reorg script; confirm the coverage gate (0 orphans, minimal missing).
4. Upload via `gsutil rsync` (above).

## Known gaps

The local dataset does not include every card for a few promo/energy sets; those
cards render as placeholders until images are sourced. See the last coverage run
for the exact list (`mep`, `sve` 017+, `svp` extras).