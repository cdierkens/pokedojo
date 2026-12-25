# UI Engineering Guidelines — Primitive-First

> The single most recurring defect class in this repo is hand-rolled UI: inputs
> with no text color (white-on-white), buttons with no loading state, pages with
> no empty/loading/error state. These rules exist to stop that.

## The rule

All UI is composed from **low-level primitives** in `packages/ui` (`@pokedojo/ui`).
Never hand-roll a control inside a route or feature component. If the primitive
you need doesn't exist, **add it to `packages/ui` first**, then use it. Never
build a one-off `<input>`/`<button>`/`<select>` with inline Tailwind.

Feature components (a search box, a deck editor, a badge list) are **compositions
of primitives** — they add layout and wiring, never control styling.

## Why

Primitives fix each problem exactly once: contrast (text token), focus ring,
label association, disabled style, error slot, and loading state. Hand-rolled
controls drift and forget one of these every time.

## Definition of done for a form control

A control is not done unless, in one place, it sets **all** of:

- `bg-*` (surface token) **and** `text-*` (content token) — never just one
- `placeholder:text-*` (muted/subtle token) for text inputs
- `border-*` (border token) + `rounded-*` (radius token)
- `focus-visible:ring-*` (ring token) — keyboard focus must be visible
- `disabled:opacity-50 disabled:pointer-events-none`
- an accessible name via label association, plus visible hint/error slots

## Primitive inventory (`packages/ui/src/components/`)

| Component | Status | Contract |
|---|---|---|
| `Button` | ✅ exists | always use `isLoading` for pending (spinner + disabled); variants include `outline` + `ghost` |
| `PageSpinner` | ✅ exists | full-page/section pending indicator |
| `Callout` | ✅ exists | inline notice (info/warn/error) |
| `Input` | ✅ exists | text input, all tokens + focus ring + disabled |
| `Textarea` | ✅ exists | same contract as Input |
| `Select` | ✅ exists | native select + chevron, same contract |
| `Combobox` | ✅ exists | controlled input + caller-filtered name suggestions, react-aria listbox/keyboard/ARIA, loading/empty/disabled states |
| `Label` / `Field` | ✅ exists | label + control + description + error wiring |
| `Checkbox` / `Switch` | ✅ exists | use `react-aria-components` |
| `Badge` | ✅ exists | semantic variants (mirror `Button` variants) — used for tags |
| `Skeleton` | ✅ exists | shimmer placeholder for loader-backed content |
| `EmptyState` | ✅ exists | icon + title + optional action — for zero results |
| `Dialog` / `ConfirmDialog` | ✅ exists | react-aria modal (focus trap, Escape); `Dialog` has header/body/footer slots |
| `ToggleChipGroup` | ✅ exists | multi-select chips (OR within group), react-aria `ToggleButtonGroup` |
| `RangeInput` | ✅ exists | labelled min/max numeric pair → `{min?, max?}` |
| `FilterChip` | ✅ exists | active-filter chip with accessible remove button |
| `ResultCount` | ✅ exists | `role=status` "Top N of M cards" summary |

If a primitive is missing from this list, **add it to `packages/ui`** (with a
Storybook story and a test) **before** any route uses that control.

## Loading states — mandatory

Every async path shows a pending state. No action may silently do nothing while
a request is in flight.

- **Form submit** → `<Button isLoading={...}>` (spinner + disabled), driven by
  `useNavigation().state === "submitting"` / `useFetcher().state`.
- **Page/section awaiting a loader** → `Skeleton` or `PageSpinner`, never a blank
  screen.
- **Search / client filter** → show a "searching…" indicator and disable the
  input while pending (`useNavigation().location` or `useFetcher`).

## Empty + error states — mandatory

- Zero results → a real `EmptyState` ("No matches for "…""), never nothing.
- Loader/action errors → inline `Callout`/`Field` error, never just a thrown 500
  or a silent `console.error`.

## Tokens, not colors

Use **semantic tokens only**. The full palette lives in
`packages/config/tailwind.config.ts` (`surface.*`, `content.*`, `border`, `input`,
`ring`, `brand`, `status-*`, `muted-*`, `accent`, `destructive`, and `overlay`
for modal scrims).

**Never** hardcode `white`, `text-gray-*`, hex values, `bg-[#...]`, or raw
`green-*`/`red-*`/`yellow-*` colors — use `status-positive` / `status-critical` /
`status-caution` instead.

**Domain-color exception:** Pokémon card art (`text-white/*` inside `Card` /
`CardDetail`) and martial-arts belt colors in `BeltOverview` are domain colors,
not UI tokens. Leave those as-is.

## Accessible components

Prefer `tailwindcss-react-aria-components` (already a plugin) for interactive
primitives — it gives keyboard/focus/ARIA behavior for free. Do not hand-roll
dropdowns, dialogs, or menus.
