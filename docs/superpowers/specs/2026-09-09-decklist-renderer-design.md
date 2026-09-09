# DeckList Renderer Design

## Summary

Build the first reusable **DeckList** renderer that turns a structured
`Decklist` (the model shipped in Spec
`2026-09-08-deck-data-model-design.md`) into a visual list: count + card
thumbnail + `CardLink` with hover preview. This is the first consumer of the
structured decklist and the thing the card-surface path has been building toward.

**Key architectural decision (replaces the earlier "batch-prefetch + thumbnails"
Approach B):** thumbnails need **no runtime fetch**. The image CDN URL is a pure
function of the card reference — `{CDN}/{tcgdexId}/{paddedCollectorNumber}.jpg` —
and the only reason a fetch was ever thought necessary is that the codebase
carries set ids in two systems (`liveCode` in `CardReference` vs `tcgdexId` on the
CDN) with no committed bridge. This spec normalizes that: a static
`liveCode → tcgdexId` table in `packages/logic` makes thumbnail URLs derivable
client-side with zero network. Names come from `entry.name`; hover previews stay
lazy via the existing `CardLink` → `useCardFace` → `card-cache` →
`/cards/:setCode/:collectorNumber.json` path. No bulk route, no batch hook, no new
DB service.

## Scope

**In scope:**

- `packages/logic`: static `LIVE_CODE_TO_TCGDEX_ID` bridge + pure
  `cardImageUrlFromRef(ref)` (thumbnails derivable from a ref alone).
- `apps/web` feature component: `DeckList` (`apps/web/app/features/decklist/`).
- Article consumer: fenced-code detection in `articles.$slug.tsx` +
  `getDecklistFenceText` helper + the N's Zoroark deck guide gets its fence tagged.
- Workshop consumer: read-only `DeckList` rendered alongside the editable decklist
  textarea in `toolbelt.workshop.$deckId._index.tsx`.

**Out of scope (dropped / deferred):**

- Bulk resource route (`/cards/bulk.json`), `useDecklistCards` hook, batch
  prefetch — **dropped**; the static bridge makes them unnecessary.
- Re-keying the image CDN to `liveCode` (infra + re-upload) — not needed once the
  static bridge exists; noted as a future option.
- Making `tcgdexId` canonical inside `CardReference` (docIds/routes/legality all
  key on `liveCode`) — a broad cross-cutting refactor, out of scope here.
- Editing decklists through the visual renderer — workshop keeps the textarea as
  the source of truth for editing.

## 1. Card Identity & Image URL

`CardReference` (`packages/types/src/decklist.ts` / `packages/logic`) is
`{ setCode: liveCode, collectorNumber }` — `liveCode` is the TCG Live code
(e.g. `"SSP"`), `collectorNumber` is a **string** (promos like `"TG017"`).

The image CDN (`packages/logic/src/card-image/url.ts`) keys on the **TCGdex id**:
`cardImageUrl(setId, localId) = {CARD_IMAGE_CDN_BASE}/{setId}/{pad(localId,3)}.jpg`,
where `CARD_IMAGE_CDN_BASE = "https://storage.googleapis.com/cdn.pokedojo.pro"`.
The set-id systems:

| Id system | Example | Used by |
|---|---|---|
| `liveCode` | `"SSP"` | decklist text → parser → `CardReference.setCode`, card docId `SSP-076`, `sets` collection key, card route `/cards/SSP/58` |
| `tcgdexId` | `"sv08"` | image CDN path only (self-hosted sv/me era sets) |
| `storedImage` | TCGdex URL | legacy (pre-SV) sets; stored in the card doc, not derivable |

`isSelfHostedSetId(tcgdexId)` (from `card-image/on-disk.ts`) distinguishes the
self-hosted sv/me sets from legacy ones. **Only self-hosted sets have a derivable
thumbnail.** Legacy sets (e.g. `SWSH` Sword & Shield era) return `null`. Note the
deck guide's `CRI` is Chaos Rising (`me04`, self-hosted) — not a legacy set.

## 2. `packages/logic` — Pure Bridge

Add to `packages/logic/src/card-image/` (new file `ref.ts`, exported via
`card-image/index.ts` and the root `index.ts`):

```ts
/** TCG Live set code → TCGdex id for self-hosted (sv/me) sets. One entry per set. */
export const LIVE_CODE_TO_TCGDEX_ID: Readonly<Record<string, string>> = {
  SSP: "sv08",
  // … one row per self-hosted set …
};

/**
 * Canonical thumbnail URL for a card ref, or null when the set is not self-hosted
 * (legacy) or unknown. Pure — no side effects.
 */
export function cardImageUrlFromRef(ref: CardReference): string | null;
```

`cardImageUrlFromRef` returns `cardImageUrl(tcgdexId, ref.collectorNumber)` when
`LIVE_CODE_TO_TCGDEX_ID[ref.setCode]` exists **and** that tcgdexId is self-hosted;
otherwise `null`. No Effect, no fetch — a plain pure function, keeping
`packages/logic` side-effect free.

**Maintenance:** the table gains one row per new self-hosted set (same
hand-maintained pattern as `FOLDER_TO_TCGDEX_ID`/`SET_CODE_OVERRIDES` in
`on-disk.ts`). A later change could code-generate it from the `sets` collection;
not in scope now.

### 2.1 Tests

- Known liveCode resolves to `{base}/{tcgdexId}/{pad(collectorNumber,3)}.jpg`.
- Legacy liveCode (e.g. `SWSH`) → `null`.
- Unknown liveCode → `null`.
- Every value in `LIVE_CODE_TO_TCGDEX_ID` is a member of `SELF_HOSTED_SET_IDS`,
  and every `SELF_HOSTED_SET_IDS` member is present (bijection guard with the
  on-disk set).

## 3. `DeckList` Component (`apps/web`)

Feature component under `apps/web/app/features/decklist/` (lives in `apps/web`,
not `packages/ui`, because it composes the route-aware `CardLink`).

```ts
interface DeckListProps {
  decklist: Decklist; // from @pokedojo/types
}
```

- Renders sections in `decklist.sections` order, each with a header
  (`Pokémon`/`Trainer`/`Energy` + section total) and one row per entry.
- Each row: **count** (a right-aligned `tabular-nums` span) + **thumbnail** + **name**.
  - Thumbnail: `<Image src={cardImageUrlFromRef(ref)}>` only when non-null.
    `Image` already provides a loading skeleton and a broken-image fallback.
    Legacy rows render count + name without a thumbnail.
  - Name: `<CardLink cardRef={ref} name={entry.name}>` — hover preview lazy-fetches
    the full face via the existing single-card `.json` route.
- Empty `decklist` (no sections) → `EmptyState`.
- No list-level loading state: thumbnails are pure URLs (no fetch), so the list
  renders immediately from the structured data. Hover errors are handled by
  `CardPreview`'s existing error state.
- Composes `@pokedojo/ui` primitives (`Image`, `Badge`, `EmptyState`, `Skeleton`)
  and `CardLink`; no raw controls, semantic tokens only (ui-engineering skill).

### 3.1 Tests

- Renders count, thumbnail `src` (derived), and `CardLink` name per entry.
- Legacy entry (null thumbnail URL) renders count + name, no `<img>`.
- Empty decklist renders `EmptyState`.

## 4. Article Consumer (`articles.$slug.tsx`)

**Detection mechanism:** a fenced code block with the `decklist` language.

`markdown-to-jsx` v9 renders a fenced block with language `L` as
`<pre><code className="language-L lang-L">…text…</code></pre>` and routes the
`code` element through the `code` override (currently `InlineCode`) and the
`pre` through the `pre` override. So the `pre` override receives a single child
element whose `className` contains `lang-decklist`.

Change the `pre` override in `apps/web/app/routes/articles.$slug.tsx` to delegate
to a tested helper:

```ts
function getDecklistFenceText(children: ReactNode): string | null;
```

- Returns the raw decklist text when the fenced block is tagged `decklist`
  (a single child element with `lang-decklist` in its className), else `null`.
- The route then: `null` → render the existing styled `<pre>`; non-null →
  `toDecklist(parseDecklist(text))` → `<DeckList decklist={…} />`.
- No change to the `code: InlineCode` override.

Update `apps/web/app/content/articles/n-s-zoroark-ex-deck-guide.mdx` so its
decklist fence (lines ~18–51) is tagged with `decklist`:
````
```decklist
Pokémon: 19
…
```
````

### 4.1 Tests

- `getDecklistFenceText` returns the text for a `lang-decklist` child and `null`
  for ordinary code/other children (pure helper, directly unit-tested).

## 5. Workshop Consumer (`toolbelt.workshop.$deckId._index.tsx`)

Render `<DeckList decklist={currentVersion.decklist} />` as the **read-only
visual counterpart** above the existing editable `<Textarea>` in the deck detail
form. The textarea stays the source of truth for editing; `currentVersion.decklist`
is already client-side data (no loader change). When no `currentVersion` exists
(legacy version not yet migrated), the preview is hidden and the form still shows
the textarea.

## 6. Error Handling & Effect Patterns

- `packages/logic` stays pure: `cardImageUrlFromRef` is a plain function, no
  Effect, no side effects, no `try/catch`.
- No new DB/service code and no new loader — nothing crosses the Effect boundary.
- Zero type assertions (`consistent-type-assertions: never`); `as const` allowed.
- Convention commits throughout (`feat(logic)`, `feat(web)`, `docs(web)`).

## 7. Files Touched (shape)

- `packages/logic/src/card-image/ref.ts` (new) — `LIVE_CODE_TO_TCGDEX_ID` +
  `cardImageUrlFromRef`.
- `packages/logic/src/card-image/index.ts` + `src/index.ts` — exports.
- `packages/logic/src/card-image/ref.test.ts` (new) — tests.
- `apps/web/app/features/decklist/DeckList.tsx` (+ `index.ts`, test) — component.
- `apps/web/app/routes/articles.$slug.tsx` — `pre` override delegates to helper;
  new `getDecklistFenceText` (could live in `features/decklist/`).
- `apps/web/app/content/articles/n-s-zoroark-ex-deck-guide.mdx` — tag the fence.
- `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx` — render `DeckList`.

## Open Questions (accepted)

- Exact placement of `getDecklistFenceText` (route file vs `features/decklist/`)
  — resolved at planning time.
- Whether `DeckList` exposes a section-count toggle or a compact variant — not
  needed for the two consumers; deferred (YAGNI).
