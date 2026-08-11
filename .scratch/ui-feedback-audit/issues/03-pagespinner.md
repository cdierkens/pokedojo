# 03 — PageSpinner + replace plain-text loading

**What to build:** A `<PageSpinner>` component (centered `<Loader2>` spinner with optional label text) shared in `@pokedojo/ui`. Then replace all 13 instances of plain `<p>Loading…</p>` text across the app with `<PageSpinner />`.

**Blocked by:** None — can start immediately.

**Status:** ready-for-agent

- [ ] `<PageSpinner>` component in `@pokedojo/ui` with optional `label` prop
- [ ] Centered layout: spinner + label below, vertically and horizontally centered in its container
- [ ] Replace plain-text loading in `toolbelt.workshop._index.tsx` (line 89-90)
- [ ] Replace plain-text loading in `toolbelt.workshop.$deckId._index.tsx` (line 62-64)
- [ ] Replace plain-text loading in `toolbelt.workshop.$deckId.$gameId.tsx` (line 37-39)
- [ ] Replace plain-text loading in `ScenarioPlayer.tsx` LoadingView (line 123-129)
- [ ] Replace "Connecting…" in `WorkshopAuthBadge.tsx` (line 12-14)
- [ ] No `<p>Loading…</p>` or `<p>...Loading...</p>` remains anywhere in `apps/web`
