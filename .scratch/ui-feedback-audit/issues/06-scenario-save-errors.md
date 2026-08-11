# 06 — Scenario save error handling

**What to build:** The scenario progress save in `gyms.$gymSlug.$scenarioSlug.tsx` currently uses raw `fetch()` with errors silently swallowed (`() => undefined`). Replace with `useFetcher` so save state is observable. Failed saves show an error notification via `useNotify`. The scenario continues playing despite save failures (non-blocking), but the user is informed.

**Blocked by:** #02 (Notification context)

**Status:** ready-for-agent

- [ ] Replace `fetch()` with `useFetcher` in the `handleSaveProgress` call site
- [ ] Failed saves trigger error notification via `useNotify()`
- [ ] Save failures are non-blocking — scenario continues playing
- [ ] No silent error swallowing — all error paths are surfaced
- [ ] Success saves are silent (no toast) — avoid notification spam during gameplay
