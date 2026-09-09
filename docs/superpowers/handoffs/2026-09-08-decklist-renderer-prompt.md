# DeckList Renderer — Next Line of Work

You are picking up the next feature in the card-surface path. The goal is a
reusable **DeckList renderer** (Spec #2) that renders a structured decklist as a
visual list — count + card thumbnail + `CardLink` with hover preview — with a
batch-prefetch loader. It is the first consumer of the structured `Decklist` data
model and the thing the whole path was building toward.

## Follow the SDLC, strictly

PRD → Spec → Implementation. This is NOT an implementation task yet. Start by
loading the `brainstorming` skill and designing Spec #2, get the user's approval,
write `docs/superpowers/specs/YYYY-MM-DD-decklist-renderer-design.md`, then
`writing-plans`, then implement via `subagent-driven-development`. Do not jump to
code.

## Dependencies — PR #384 must land first

The deck data model lives on **PR #384** (`feat/deck-data-model`, decklist renderer
depends on it):
- `DeckVersion` now stores a structured `decklist: Decklist` (not `decklistText`).
- `Decklist = { sections: [{ type: "Pokémon"|"Trainer"|"Energy", entries: [{ count, name, ref: { setCode, collectorNumber: string } }] }] }`.
- `@pokedojo/logic` now exports (from root): `parseDecklist`, `serializeDecklist`,
  `toDecklist`, `migrateDeckVersion`. `packages/types` exports `DecklistSchema`,
  `CardReferenceSchema`, `DecklistEntrySchema`, `DecklistSectionSchema` + types.
- Legacy text-only versions migrate lazily on read (`migrateDeckVersion`).

Base the new worktree off the latest `origin/main` AFTER #384 merges. If it hasn't
merged, base off `feat/deck-data-model` and say so. **Per AGENTS.md: `git fetch
origin main --prune` then `git worktree add .worktrees/feat/decklist -b
feat/decklist origin/main`** — never off the current checkout's HEAD.

## Already-shipped building blocks (use, don't rebuild)

- `packages/ui`: `Image` (loading skeleton + error fallback), `CardFaceBody`,
  `CardPreview` (hover content with pending/error states), `HoverCard` (a11y
  hover/focus popover), `CardFace`, `Skeleton`, `EmptyState`, `Badge`.
- `apps/web`: `CardLink` (`apps/web/app/features/card-detail/CardLink.tsx`) —
  route-aware `<Link>` to `/cards/:setCode/:collectorNumber` with lazy hover
  preview; props `{ cardRef, card?, name?, children? }`. Pass a prefetched `card`
  to skip the lazy fetch. Plus `useCardFace` + module-level `card-cache`.
- `packages/db`: `CardSearch.getByRefs(refs)` — batched lookup built for
  "decklist pages" (bulk prefetch). `CardSearch.getByRef`.
- Card detail route + single-card JSON resource route already exist.

## Agreed design direction (from prior brainstorming — validate, don't relitigate)

**Approach B: batch-prefetch + thumbnails.** Add a bulk resource route
(`/cards/bulk.json` or similar, calling `CardSearch.getByRefs`, returns
`CardFace[]`); a `useDecklistCards(refs)`-style hook fetches all faces once and
hydrates the `card-cache`; each row = count + thumbnail (`Image`) + `CardLink`
(name). Card images live in the card doc — no URL is derivable from ref alone, so
thumbnails require the batch fetch.

## Two target consumers

1. **Workshop deck detail** (`apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`)
   — currently a raw-text `<Textarea>` of the decklist. Deck data loads client-side
   via `runWorkshop`/`WorkspaceStore` (Firebase client SDK); the decklist is now
   `currentVersion.decklist` and the paste box shows `serializeDecklist(...)`.
2. **N's Zoroark deck guide** (`apps/web/app/content/articles/n-s-zoroark-ex-deck-guide.mdx`)
   — the decklist is a plain fenced code block (lines ~18–51). Articles render via
   `markdown-to-jsx` with an `MDXComponents` override map in
   `apps/web/app/routes/articles.$slug.tsx` (NOT a real MDX compiler). Decide the
   detection mechanism (e.g. a `lang-decklist` fence + `pre`/`code` override that
   swaps in `DeckList`); it must be a deliberate, tested choice.

## Technical facts that matter

- `CardReference.collectorNumber` is a **string** (promo/TG ids). Decklist fixtures
  must use strings (`"58"`, not `58`).
- The workshop decklist is client-side data; server loaders can't prefetch it
  without a refactor. The bulk route is a client-side fetch after hydration.
- Loading/empty/error states are mandatory (ui-engineering skill): skeleton rows,
  `EmptyState` for no cards, inline error on batch-fetch failure with names still
  rendering as working `CardLink`s.
- Effect 3.21.2 + `@effect/schema` only; zero type assertions (except the sanctioned
  `toRecord` boundary pattern); no `try/catch`; conventional commits.
- `packages/logic` must stay side-effect free.

## Deliverable for this session

A reviewed Spec #2 design doc (and, if approved, an implementation plan). Then
implement via subagent-driven-development, run the project `code-review` skill with
a fresh-subagent verdict, and verify `pnpm typecheck && pnpm lint && pnpm test`
green locally before pushing the PR.

## Reference files

- `docs/superpowers/specs/2026-09-08-deck-data-model-design.md` (the model this builds on)
- `docs/superpowers/plans/2026-09-08-deck-data-model.md` (how it was built)
- `docs/superpowers/specs/2026-09-08-card-link-hover-detail-design.md` (the original deferred "DeckList renderer" notes, §Out of scope)
- `agent-patterns/reading-data.md`, `docs/agents/ui-guidelines.md`, `AGENTS.md`