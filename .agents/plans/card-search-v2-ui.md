# Card Search v2 — PR 3: UI — Task Breakdown

Spec: `docs/specs/2026-09-18-card-search-v2.md` "PR 3 — UI". Branch `feat/card-search-v2-ui`.
Builds on #445 (engine contract). Load `ui-engineering` before touching `.tsx`.

## v1 decisions (autonomous, "trim freely" per spec)
- **Facets in the dialog:** Card Type, Trainer Type, Type, Stage, Mechanic (`ex`), HP (min/max), Has Ability, Weakness, Resistance, Function (verbs). Deferred: Set, Rarity, Attack cost, Retreat, Attack energy — they still render/remove as chips if present in the URL or emitted by the parser.
- **`RangeInput` is a min/max pair** of numeric `Input`s (spec said comparator + number); it maps 1:1 onto `NumericRange` and the `hp=60-120` URL form.
- **New text → re-parse.** The search `Form` submits `q` + `format` + hidden facet params without `m`, so typed text is parsed and unioned with the current facets (D5). Chip removal and dialog Apply navigate with `m=1` (no re-parse).
- **Live count:** dialog footer uses `useFetcher` against the same route with `count=1` (loader runs `limit: 0`, returns `totalMatching`), debounced 300 ms.
- **Format `Select`:** Standard enabled; Expanded/GLC disabled options.
- E2E for the modal flow is deferred: the route is behind the `card-search` flag, which the E2E harness does not enable.

## Tasks (all ✅)
1. **Adding `Dialog` primitive** — `packages/ui/src/components/Dialog.tsx` (+test, story). RAC `ModalOverlay/Modal/Dialog/Heading`; props `open, onOpenChange, title, description?, footer?, children, size?`.
2. **Adding `ToggleChipGroup` primitive** — RAC `ToggleButtonGroup selectionMode="multiple"`; `options[{value,label}]`, `value: ReadonlySet<string>`, `onChange(Set)`, `aria-label`. Complete control contract on each chip. (+test, story)
3. **Adding `RangeInput` primitive** — min/max `Input`s inside a `Field`-style label; `value: {min?,max?}`, `onChange`. (+test, story)
4. **Adding `FilterChip` + `ResultCount` primitives** — chip with label and remove `×` (`aria-label="Remove <label>"`); `ResultCount({shown,total,query})`. (+tests, story)
5. **Adding pure facet presentation helpers** — `apps/web/app/features/card-search/facet-chips.ts`: `facetChips(spec) → {key,label,remove:(spec)=>spec}[]`; `FACET_OPTIONS` (labels for dialog); `removeFacetValue`. (+test)
6. **Adding `count=1` mode to the loader** — `limit: 0` when `count=1`; returns same shape. (+ no redirect in count mode)
7. **Composing the route** — `toolbelt.card-search.tsx`: `Input` + Filters `Button` (active-count `Badge`) + format `Select`; chip row; `FilterDialog` (`features/card-search/FilterDialog.tsx`) with debounced count; `EmptyState` gains "Clear filters"; `ResultCount` for "Top N of M".
8. **Docs** — `docs/agents/ui-guidelines.md` primitive inventory + `ui-engineering` skill table; spec Testing section note on deferred E2E.

## Deviations
- Task 5 became `facet-chips.ts` exporting `facetChips`, `removeFacetChip`, `countActiveFacets` and the option lists; the dialog owns the `FacetSpec` draft.
- Bug found in manual smoke: dialog draft was reset every render because the route re-derived `facets` each render. Fixed with `useMemo` in the route and open-transition reset in `FilterDialog`.
- Worktrees need `apps/web/.env` + `.env.local` (gitignored) symlinked from the primary checkout or the client bundle throws `auth/invalid-api-key` and never hydrates.
