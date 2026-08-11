# 05 — Fetcher feedback: kata graduation + gym leader

**What to build:** The kata graduation mutation and gym leader completion mutation — which currently fire-and-forget via `fetcher.submit()` with no feedback — are wired to observe `fetcher.state` and `fetcher.data`. During submission, the trigger button shows a loading spinner (using the upgraded `<Button>` from #01). On success, a notification toast appears (using `useNotify` from #02). On error, an error toast appears and the UI reflects the failure.

**Blocked by:** #01 (Button with isLoading), #02 (Notification context)

**Status:** ready-for-agent

- [ ] `dojo.$beltSlug.$kataSlug.tsx` — fetcher state drives button loading state during graduation
- [ ] `dojo.$beltSlug.$kataSlug.tsx` — success notification on graduation save
- [ ] `dojo.$beltSlug.$kataSlug.tsx` — error notification + inline message if save fails
- [ ] `dojo.$beltSlug.gym-leader.tsx` — fetcher state drives button loading state during completion
- [ ] `dojo.$beltSlug.gym-leader.tsx` — success notification on completion save
- [ ] `dojo.$beltSlug.gym-leader.tsx` — error notification + inline message if save fails
- [ ] Graduation/completion buttons use `<Button>` from `@pokedojo/ui` with `isLoading` prop
