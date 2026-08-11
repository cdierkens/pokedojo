# 07 — Workshop loading states

**What to build:** All workshop action buttons (save deck, add game, parse & save, create deck, delete deck) show a loading spinner and are disabled during their async operations. Uses the upgraded `<Button>` from #01 with the `isLoading` prop driven by local async state. Users cannot queue multiple saves or submits simultaneously.

**Blocked by:** #01 (Button with isLoading)

**Status:** ready-for-agent

- [ ] `toolbelt.workshop.$deckId._index.tsx` — "Save deck" button shows spinner + disables during save
- [ ] `toolbelt.workshop.$deckId._index.tsx` — "Parse & save" button shows spinner + disables during parse
- [ ] `toolbelt.workshop.$deckId._index.tsx` — Delete game button shows spinner + disables during delete
- [ ] `toolbelt.workshop._index.tsx` — "New deck" button shows spinner + disables during create
- [ ] All workshop buttons use `<Button>` from `@pokedojo/ui` with `isLoading` prop
- [ ] Form controls (inputs, textareas) remain enabled while saving (only buttons disable)
