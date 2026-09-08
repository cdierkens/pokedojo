# Card Link, Hover Preview, and Card Detail Design

## Summary

Build the first cross-feature card surfaces: an inline `CardLink` that shows a
full-text hover preview (`CardPreview`) and navigates to a new card detail page.
This is the reusable unit that later features — deck lists, clickable types,
articles — will compose. The hover preview renders the full card as real text
(`CardFaceBody`, extracted from the existing `CardFace`), treating the card image
as a decorative companion, so it is a11y-correct for keyboard and screen-reader
users. Card identity is the lossless `CardReference { setCode, collectorNumber }`;
the detail URL is `/cards/:setCode/:collectorNumber`, with the set landing page
seam (`/sets/:setCode`) reserved but deferred.

## Scope

**In scope (this spec):**

- `packages/ui` primitives: `HoverCard`, `Image`, `CardFaceBody` (extracted from
  `CardFace`), `CardPreview`.
- `apps/web` feature component: `CardLink` + `useCardFace` hook + module-level
  card cache.
- `packages/db` + `packages/logic`: `CardSearch.getByRef(ref)` and
  `CardSearch.getByRefs(refs[])`.
- Routes: card detail page `/cards/:setCode/:collectorNumber` (top-level, not
  feature-flagged) and a loader-only resource route for single-card JSON used by
  the hover lazy-fetch.

**Out of scope (deferred to later specs):**

- `DeckList` renderer (parses `decklistText` → sections → rows composing
  `CardLink` + `Image` + count, with a batch-prefetch loader). Consumes `CardLink`.
- Clickable types/weakness/resistance → search (`TypeBadge` + a type facet param
  on the card-search route).
- Set landing page `/sets/:setCode` (route seam reserved; set name renders as
  text, not a link, for now).
- Generic `Card` surface container and generic `Dialog` — not needed by this
  design; the detail page is a route, not a modal.
- `CardThumbnail` — deferred; the future `DeckList` uses `Image` directly with
  sizing.

## 1. Card Identity & Routing

- `CardLink` identity = `CardReference { setCode, collectorNumber }` (lossless,
  matches the decklist parser output and `CardRepository.getCard`).
- Detail route: `/cards/:setCode/:collectorNumber`.
- Resource route (loader-only, returns `CardFace` JSON): same path with a
  `.data` suffix or equivalent React Router resource-route convention
  (implementer follows `agent-patterns/remix-routes.md` + version-baseline).
- Set landing seam `/sets/:setCode`: reserved; not built in this spec. The detail
  page renders the set name as plain text.
- Top-level route (not under `/toolbelt`), not feature-flagged.

## 2. New Read Surface (`CardSearch`)

Today `CardSearch.getByDocId(docId)` is the only path that returns a full
`CardSearchResult` (which includes `image`), but it requires the padded doc ID
(`SSP-076`). Padding width is set-specific (read from the `sets` doc
`paddingWidth`, default 3). `CardRepository.getCard(ref)` resolves padding but
returns `ResolvedCard` (legality-focused, no image/hp/rarity).

Add to the `CardSearch` interface (`packages/db/src/queries/card-search.ts`) and
the Firestore implementation:

- `getByRef(ref: CardReference): Effect<CardSearchResult | null, CardSearchQueryError>`
  — resolve `paddingWidth` from the set doc (mirroring `card-repository-firestore.ts`),
  build the doc ID, delegate to `getByDocId`.
- `getByRefs(refs: readonly CardReference[]): Effect<readonly CardSearchResult[], CardSearchQueryError>`
  — batched variant for future decklist prefetch. Resolves each ref's padding and
  reads docs in parallel.

No name→face bulk query is added: related prints render as `CardLink`s that
lazy-fetch on hover, so `ResolvedCard` (name + ref) is sufficient there.

## 3. `packages/ui` Primitives

### 3.1 `HoverCard`

RAC-based compound primitive (the repo builds a11y controls on
`react-aria-components`; Radix is not a dependency):

- `<HoverCard>` / `<HoverCard.Trigger>` / `<HoverCard.Content>`.
- Built on RAC `Tooltip`/`TooltipTrigger`, which opens natively on hover **and**
  keyboard focus.
- ~200ms open / ~150ms close delays to prevent flicker; Esc dismisses; mouse
  leave closes; content is non-interactive (info only).
- RAC handles viewport collision (flip/shift).
- Styled with semantic tokens only, `cn()` helper, one file + Storybook story +
  component test, matching existing primitive conventions.

### 3.2 `Image`

Card-image primitive replacing `CardFace`'s raw `<img>`:

- Props: `src`, `alt`, `className`, plus `HTMLAttributes<HTMLImageElement>`.
- Skeleton while loading (reuses `Skeleton`), error fallback (broken image →
  placeholder icon) via `onError` state.
- Caller passes `alt`; `CardFace`/`CardPreview` pass `alt=""` (decorative —
  adjacent text carries the semantics), standalone thumbnails pass the card name.

### 3.3 `CardFaceBody` (extraction)

Extract the text-only column of the existing `CardFace`
(`packages/ui/src/components/CardFace.tsx`) into a shared `CardFaceBody`
component:

- Contents: name + suffix badge, HP + types + stage, abilities (name + effect),
  attacks (name + damage badge + cost badges + effect), rule-box effect,
  trainerType/energyType badges, weakness/resistance/retreat, set footer
  (setName · localId · rarity · regulationMark).
- `CardFace` becomes `[Image] + CardFaceBody`; `CardPreview` becomes
  `[small Image on top] + CardFaceBody`.
- No duplication, both stay in sync. Existing `CardFace` consumers
  (`toolbelt.card-search.tsx`, deck-audit, etc.) are unaffected.

### 3.4 `CardPreview`

Hover content for `CardLink`:

- Compact image-on-top layout + `CardFaceBody`.
- Full card as real text (reuses `CardFaceBody`), image `alt=""` (decorative).
- Sizing: fixed max-width (~20rem), internal scroll past a max-height (~70vh),
  viewport collision via `HoverCard`.
- Composes `Image` + `CardFaceBody` + `HoverCard.Content` styling. Takes
  `{ card: CardFaceData }` (data already resolved by `CardLink`/`useCardFace`).

## 4. `apps/web` Feature Components

### 4.1 `CardLink`

Route-aware feature component (lives in `apps/web`, not `packages/ui`, because it
depends on `react-router` `Link` + the card fetch hook). Composition-first, no
boolean configurator props:

```ts
interface CardLinkProps {
  ref: CardReference;         // identity { setCode, collectorNumber }
  card?: CardFaceData;        // optional prefetched face (hydrates cache)
  name?: string;              // display name when face not yet resolved
  children?: ReactNode;       // overrides label; default = name ?? card.name
}
```

- Renders `<Link to="/cards/:setCode/:collectorNumber">` wrapping children.
  Zero knowledge of count/thumbnail.
- Internally composed as:
  `<HoverCard><HoverCard.Trigger><Link>…</Link></HoverCard.Trigger><HoverCard.Content><CardPreview …/></HoverCard.Content></HoverCard>`.
- Hybrid data: use the `card` prop if present, else `useCardFace(ref)`.
- Pending/error states: skeleton while fetching, inline error + retry on failure,
  and the link's click-through always works (hover failure never blocks
  navigation).

### 4.2 `useCardFace` hook + cache

- `useCardFace(ref: CardReference): { card: CardFaceData | null, status: "idle" | "loading" | "success" | "error", retry: () => void }`.
- Module-level cache keyed by ref (card data is immutable; no TTL).
- Hydrated by prefetched faces (the `card` prop path) and by the future decklist
  batch-prefetch.
- On miss: fetch the resource route `/cards/:setCode/:collectorNumber.data` →
  `CardFace` JSON; store in cache.

## 5. Routes

### 5.1 Card detail page

`apps/web` route `/cards/:setCode/:collectorNumber` (top-level, no flag):

- Loader (Effect program via `runLoader`, following `toolbelt.card-search.tsx`):
  - `CardSearch.getByRef({ setCode, collectorNumber })` → `CardFace`; throw 404
    `Response` when null.
  - `CardRepository.getCardsByName(name)` → related prints, excluding self →
    `ResolvedCard[]` rendered as `CardLink`s (name + ref; faces lazy-fetch on
    hover).
  - Legality derived from `regulationMark >= "H"` (Standard) — matches existing
    logic in `card-repository-firestore.ts`; no separate `getCard` call.
- Renders: full `CardFace` + legality badge + "Other prints" list of `CardLink`s
  + set-name breadcrumb (text, not a link yet).
- `buildMeta` SEO (name, set); `ErrorBoundary` → 404.

### 5.2 Resource route

Loader-only route returning `CardFace` JSON for the hover lazy-fetch. Same
identity params, single-card `getByRef`. Follows React Router v8 resource-route
conventions.

## 6. Error Handling & Effect Patterns

- All reads via `CardSearch`/`CardRepository` Effect services, provided at the
  loader boundary (layers composed in the route file, like `toolbelt.card-search.tsx`).
- No blanket `try/catch`; map failures via `Effect.mapError`/`runLoader`.
- Boundary data decoded with `Schema.decodeUnknown` where shapes cross the
  Firestore/client boundary (follows existing `CardSearch` projections).
- Zero type assertions (`consistent-type-assertions: never`); `as const` allowed.

## 7. Testing

- `packages/db`: unit tests for `getByRef`/`getByRefs` using the existing
  fake-layer pattern (inject a fake `CardSearch`; verify padding resolution +
  doc-ID construction + missing-card → null).
- `packages/ui`: component tests for `Image` (skeleton → loaded → error),
  `CardPreview` (full text + decorative image), `CardFaceBody` (extraction keeps
  `CardFace` output stable); Storybook stories per primitive.
- `apps/web`: component tests for `CardLink` with a faked `useCardFace`
  (prefetched face path, lazy path, error path, click navigates);
  loader tests for the detail route (found → 200 data, not found → 404).

## 8. Files Touched (shape)

- `packages/logic` — extend `CardSearch` interface (types only).
- `packages/db/src/queries/card-search.ts` — interface methods.
- `packages/db/src/queries/card-search-firestore.ts` — `getByRef`/`getByRefs`
  impl (+ tests).
- `packages/ui/src/components/HoverCard.tsx`, `Image.tsx`, `CardFaceBody.tsx`,
  `CardPreview.tsx` (+ tests + stories), `CardFace.tsx` (refactor to compose
  `Image` + `CardFaceBody`), `index.ts` (exports).
- `apps/web/app/features/cards/CardLink.tsx`, `useCardFace.ts`, `card-cache.ts`.
- `apps/web/app/routes/cards.$setCode.$collectorNumber.tsx` (detail) +
  resource-route file.

## Open Questions (accepted)

- Exact resource-route file naming: resolved at planning time per
  `agent-patterns/remix-routes.md`.
- `useCardFace` hook placement under `features/cards/`: flexible.