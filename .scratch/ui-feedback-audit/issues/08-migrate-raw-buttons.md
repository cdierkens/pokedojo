# 08 — Migrate remaining raw `<button>` to `<Button>`

**What to build:** After all button-touching tickets (#04, #05, #07) have landed, migrate every remaining raw `<button>` element in `apps/web` to use the shared `<Button>` component from `@pokedojo/ui`. This covers deck-check submit, deck-audit submit, waitlist form, workshop auth badge, and any other raw buttons. No more duplicate Tailwind button classes anywhere in the app.

**Blocked by:** #01 (Button with isLoading), #04 (XState buttons already updated), #05 (kata/gym buttons already updated), #07 (workshop buttons already updated)

**Status:** ready-for-agent

- [ ] `toolbelt.deck-check.tsx` — submit button uses `<Button isLoading={isSubmitting}>`
- [ ] `toolbelt.deck-audit.tsx` — submit button uses `<Button isLoading={isSubmitting}>`
- [ ] `WaitlistForm.tsx` — already uses `<Button>`, but add `isLoading` based on `useNavigation`
- [ ] `WorkshopAuthBadge.tsx` — send/sign-in buttons use `<Button>`
- [ ] `ImportExportButtons.tsx` — import/export buttons use `<Button>`
- [ ] Zero `<button className="..."` elements remain in any route or feature file
- [ ] All buttons have consistent variant, size, and loading behavior
