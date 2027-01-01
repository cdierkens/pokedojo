# Card Image Hosting (self-hosted GCS)

Card images are served from our own **public GCS bucket**, directly from
`storage.googleapis.com`. GCS serves publicly-cached objects from Google's edge
automatically (honoring object `Cache-Control`), so no Cloud CDN / load balancer
is needed at this traffic level. The third-party TCGdex CDN (`assets.tcgdex.net`)
is no longer used for the self-hosted (Standard) sets.

- Base URL: `https://storage.googleapis.com/cdn.pokedojo.pro`
- Bucket: `cdn.pokedojo.pro` (public read via IAM `allUsers`, uniform bucket-level access)
- Base constant: `CARD_IMAGE_CDN_BASE` in `packages/logic/src/card-image/url.ts`

> **Why not Cloud CDN / Media CDN?** Media CDN is allow-list-gated (the EdgeCache
> APIs return "Method not found" until Google authorizes the project). Cloud CDN
> requires an external load balancer (~$18/mo forwarding rule). Both are
> unnecessary until egress justifies them — GCS's own edge cache suffices for
> public image objects.

## Object key scheme

Every card image lives at:

```
{tcgdexId}/{pad(localId, 3)}.jpg
```

- `tcgdexId` = the card's `setId` field (e.g. `sv08`, `me02.5`, `sv03.5`).
- `localId` = the card's collector number, zero-padded to 3 for numeric ids
  (`76` → `076`); non-numeric ids (`TG017`, `SV001`) are left verbatim.

Example: Surging Sparks #076 → `https://storage.googleapis.com/cdn.pokedojo.pro/sv08/076.jpg`.

Runtime URL construction is pure and lives in `packages/logic/src/card-image/`.
`cardImageSrc(set, localId)` in `resolve.ts` is the single image-resolution path:
self-hosted sets serve from our bucket via `cardImageUrl(setId, localId)`; every
other set falls back to TCGdex (`assets.tcgdex.net/en/{era}/{tcgdexId}/{localId}/
high.webp`, where `era` is the catalog's TCGdex serie id and the numeric localId is
padded to the catalog `paddingWidth`, matching TCGdex's per-set convention). Two
public entry points wrap it:

- `cardImageUrlFromRef(ref)` — decklists and article card strips (live code +
  collector number). Returns null only when the live code is absent from the catalog.
- `cardImageUrlFromTcgdexId(cardId)` — scenario player and replay boards
  (`apps/web/app/features/scenario-player/Card.tsx`). Returns null when the id is
  unparsable or its set is absent from the catalog.

`packages/db/src/queries/card-search-firestore.ts` (`resolveCardImage`) is the one
deliberate exception: card search / card detail / related prints call `cardImageUrl`
for self-hosted sets and otherwise prefer the per-card TCGdex image string stored on
the Firestore doc over a derived URL.

Set identity and hosting come from the generated set catalog
(`packages/logic/src/set-catalog`, `selfHosted` flag) — there is no hand-maintained
Live-code → TCGdex map and no renderer implements its own fallback. The image
object key is always padded to width 3, independent of the catalog's
`paddingWidth` (the bucket's files are physically named that way).

## Scope

Only the current-Standard (H-on) sets are self-hosted: the `sv` + `me` eras
(26 sets). Legacy sets (pre-Scarlet-&-Violet) are intentionally not served.

The source dataset lives in `docs/assets/images/` (gitignored; NOT in the repo).
Modern folders use a `tcgdexId`-derived on-disk code with a 4-row override table
in `apps/ingest/src/scripts/card-image-on-disk.ts`:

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
disk); `sourceFilesUnmatched` should be 0.

## Uploading to GCS

```bash
gsutil -m rsync -r -d docs/assets/images-canonical \
  gs://cdn.pokedojo.pro/ \
  -h "Cache-Control:public,max-age=31536000,immutable"
```

Images are immutable; the 1-year immutable `Cache-Control` lets GCS (and browser
caches) serve them without revalidation.

## Adding a new Standard set

1. Drop the set's images into `docs/assets/images/<folder>/` using the modern
   `{code}_en_{number}(_std|-N)?.jpg` naming (or a folder listed in
   `FOLDER_TO_TCGDEX_ID`).
2. Add/confirm the folder→tcgdexId entry in
   `apps/ingest/src/scripts/card-image-on-disk.ts` (used only by the reorg
   script that reads the files).
3. Run the reorg script; confirm the coverage gate (0 orphans, minimal missing).
4. Upload via `gsutil rsync` (above).
5. Run `pnpm ops set-catalog` and commit the regenerated
   `packages/logic/src/set-catalog/catalog.generated.ts`. The catalog's
   `selfHosted` flag is derived from the uploaded `coverage.json`, and the
   scheduled `scheduled-checks.yml` `set-catalog-check` job fails if the
   committed module drifts from Firestore `sets` + coverage. Renderers pick the
   new set up from the catalog — no
   other map to update.

## Known gaps

The local dataset does not include every card for a few promo/energy sets; those
cards render as placeholders until images are sourced. See the last coverage run
for the exact list (`mep`, `sve` 017+, `svp` extras).