---
name: ui-engineering
description: Use when building or modifying any UI in apps/web or packages/ui — adding a component, form, button, input, page, or styling. Enforces primitive-first composition, complete control contracts, pending/empty/error states, and semantic tokens only. Load before writing any .tsx that renders UI.
---

# UI Engineering — Primitive-First

The #1 recurring defect in this repo is hand-rolled UI: white-on-white inputs
(missing `text-*` token), buttons that silently do nothing while pending, and
blank screens on zero results. This skill exists to stop that class of bug.

Full spec: `docs/agents/ui-guidelines.md`.

## Non-Negotiable Rules

1. **Never hand-roll a control.** No raw `<input>`, `<button>`, `<select>`,
   `<textarea>`, `<label>`, or `<a>`-as-button anywhere outside `packages/ui`.
   Every control comes from `@pokedojo/ui`. If a primitive is missing, **add it
   to `packages/ui` first** (with a test + Storybook story), then use it.
2. **A control is not done until it sets, in one place:** `bg-*` **and** `text-*`
   + `placeholder:text-*`, `border-*`, `rounded-*`, `focus-visible:ring-*`,
   `disabled:opacity-50 disabled:pointer-events-none`, plus an accessible name
   (label association) and hint/error slots.
3. **Every async action shows a pending state.** `Button isLoading` for submits
   (`useNavigation`/`useFetcher` state). `Skeleton`/`PageSpinner` for loader-backed
   pages. Searches show "searching…" and disable while pending.
4. **Always render empty + error states.** Zero results → `EmptyState`. Errors →
   inline `Callout` or field error — never `console.error` or a blank page.
5. **Semantic tokens only.** Never raw colors (`white`, `text-gray-*`, hex,
   `bg-[#...]`, `green-500`, `red-500`, …). Use the tokens in
   `packages/config/tailwind.config.ts` (`surface.*`, `content.*`, `border`,
   `input`, `ring`, `brand`, `status-*`, `overlay`).
6. **Compose primitives.** Feature components add layout/wiring only, never
   control styling (colors, contrast, focus).

## Primitive inventory (`packages/ui/src/components/`)

| Primitive | Use for |
|---|---|
| `Button` | every action; `variant` + `size` + `isLoading` (spinner+disabled) |
| `Input` | single-line text; full control contract |
| `Textarea` | multi-line text; same contract |
| `Select` | native select + chevron |
| `Label` / `Field` | label + control + description + error wiring |
| `Checkbox` / `Switch` | react-aria-components (keyboard/focus/ARIA for free) |
| `Badge` | tags / status labels |
| `Skeleton` | shimmer for loader-backed content |
| `EmptyState` | icon + title + optional action for zero results |
| `PageSpinner` | full-page/section pending |
| `Callout` | inline info/warn/error notice |
| `Dialog` / `ConfirmDialog` | react-aria modal; `Dialog` has header/body/footer slots |
| `ToggleChipGroup` | multi-select chips, OR within group |
| `RangeInput` | min/max numeric pair |
| `FilterChip` / `ResultCount` | active-filter chip with remove; result summary |

## Do

```tsx
import { Button, Field, Input } from "@pokedojo/ui";

<Field htmlFor="email" label="Email" error={error}>
  <Input id="email" name="email" placeholder="you@example.com" />
</Field>
<Button isLoading={isSubmitting} type="submit">Save</Button>
```

## Don't

```tsx
// No raw controls, no inline token plumbing, no missing states.
<input className="rounded-lg border bg-surface px-4" />            // ← incomplete: no text-*
<button className="bg-brand text-white">Save</button>             // ← raw + raw color
{results.length === 0 ? null : <List />}                          // ← no empty state
```

## Domain-color exception

Card art (`text-white/*` on `Card`/`CardDetail`) and martial-arts belt colors in
`BeltOverview` are domain colors, not UI tokens — leave them. UI status/feedback
colors (green/red/yellow success/error/warning) MUST use `status-positive` /
`status-critical` / `status-caution`.
