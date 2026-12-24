---
title: Printing-aware deck builder in Workshop (review fix round 1)
status: superseded
date: 2026-12-24
Supersedes: docs/specs/2026-12-23-deck-builder.md
---

# Printing-aware deck builder in Workshop (review fix round 1)

## Source

- Ticket: [#125](https://github.com/cdierkens/pokedojo/issues/125)
- Plan: `docs/plans/2026-12-23-deck-builder.md` (status: active; plan challenge round 6 pass/90)
- Original spec: `docs/specs/2026-12-23-deck-builder.md` (status: active; spec challenge round 7 pass/90)
- Review: `docs/reports/review-change-125-round-1.report.json` (fail/revise, confidence 84; findings F1–F17)

This revision changes only the touchpoints below. Everything else in the original spec stays in force. No behavior or scope change beyond the fixes is introduced; F5 amends the search transport detail recorded in the original spec (direct fetch with hardening instead of `useFetcher().load`). Evidence for the amendment: the route is loader-only, so a direct request returns its JSON envelope as-is (the same `data()` resource-route mechanism `toolbelt.workshop.inbox-decklist.tsx` uses), whereas `fetcher.load` goes through single-fetch `.data` turbo-stream encoding — in the first E2E run a plain-JSON mock for that `.data` request failed to decode and surfaced the route ErrorBoundary (500) instead of inline results, and expected failures could not be mocked deterministically. The fix round adds an unmocked real-transport E2E assertion (search against the emulator-backed app renders a decodable envelope/empty state) so direct fetch is proven against the real server, not only mocks.

## Change summary (by finding)

### F1 (block): ruleset switch must not overwrite paste-mode edits

In `updateMetadata` (deck route): only copy the structured draft into `pasteText` on a Standard -> non-Standard switch when the currently visible editor is `builder`. When the visible editor is already `paste` (flag-off, invalid-paste round trip), switching rulesets preserves `pasteText` verbatim.

### F2 (block): in-flight save must snapshot the submitted payload

- `submitSave` captures a snapshot at submit time: `{ decklistText, draftSnapshot }` where `draftSnapshot` is a deep clone of the draft (decklist via the exported `cloneDecklist` helper in `draft.ts`, pasteText, normalized metadata) used to build the FormData. Store it in a ref (`pendingSaveRef`).
- The completion effect builds the new baseline from the **snapshot**, not the live draft: `savedVersion.decklist = toDecklist(parseDecklist(snapshot.decklistText))`.
- Snapshot equality is pinned: live draft equals snapshot iff normalized metadata (`name`, `notes`, `archetype`, `format`, `ruleset.id/label`) matches AND `pasteText` matches AND `decklistsEqual(toDecklist(parseDecklist(serializeDecklist(liveDecklist))), toDecklist(parseDecklist(serializeDecklist(snapshotDecklist))))`. If equal, reseed the draft from the new baseline (clean); if different (edits during flight), keep the live draft unchanged so it stays dirty against the new baseline and the unsaved guard still applies.
- Loader-reseed race: track `optimisticBaselineKey` (`` `${savedDeck.currentVersionId}:${savedDeck.updatedAt}` `` from the save result). The render-phase reseed always calls `setSeedKey(baselineKey)` when `baselineKey` changes; it reseeds baseline/draft only when `baselineKey !== optimisticBaselineKey` (equal means the optimistic baseline already reflects this loader state).

### F3 (fix): materialized Function state must not resurrect or fold across modes

In `BuilderSearchPanel`:

- The fold effect only applies when `data.ok && data.mode === "function" && mode === "function"`.
- `clearSearch` also clears `data`, `lastParamsRef`, `appliedParamsRef`, `submittedQ`, and materialized state, and owns the searching state: it increments `requestIdRef`, aborts the in-flight controller, and sets `isSearching(false)` (the superseded request's guarded `finally` then no-ops).
- Switching mode (`Cards` <-> `Function`) clears `data`, `lastParamsRef`, `appliedParamsRef`, and materialized state (clicked facets are kept).

### F4 (fix): `DeckMetadataFields` controlled mode derives from `value`

When `value` is supplied, all rendered choices (ruleset choice, open id/label, format choice, custom format) derive from `value` on every render, and every handler computes its `emit()` inputs from those value-derived locals; internal `useState` is used only when uncontrolled. Handlers still call `onChange` with normalized values. Add a rerender test: controlled value changes from Expanded to Standard -> selects reflect Standard without remount, then changing Format emits a payload built from the new Standard value (not stale internal state).

### F5 (fix, transport amendment): direct fetch with hardening

Replace the original spec's `useFetcher().load` touchpoint with direct `fetch`:

- `AbortController` per submit plus a latest-request sequence guard (`requestIdRef` incremented on every `load`): abort the previous request on new submit, mode switch, unmount, and Clear search; ignore aborted/superseded responses entirely — only the latest request may call `setData` or `setIsSearching(false)`, and a superseded request's `finally` is a no-op (no searching flicker, no fold of stale data under a new `q`).
- Mode buttons and filter trigger are disabled while searching.
- Envelope guard validates the full shape: `ok: true` requires `mode`, `results` array, `totalMatching` number, `textFacetsParams` string; `ok: false` requires `error.code`/`error.message` strings. Anything else renders the unavailable Callout (no crash on `data.results`).
- Retry reuses the last submitted path through the same `load` helper.
- Real-transport evidence: add an unmocked Workshop E2E case (no `page.route` mock) that submits a Cards search against the emulator-backed app and asserts a decodable envelope renders (empty state on the empty pool, no ErrorBoundary), proving direct fetch against the real React Router resource route.

### F6 (fix): Discard resets editor intent

`discardAndContinue` also resets `editorIntent` to `builder` when `cardSearchEnabled && isStandardRuleset(baseline.ruleset)`, else `paste`, so a clean Standard deck does not show the invalid-paste note.

### F7 (fix): Copy list in paste mode

Paste branch renders a `Copy list` button using the shared clipboard helper, copying `saveDecklistText(draft, "paste")` (the visible paste text), with copied/error states like `BuilderDecklist`.

### F8 (fix): disabled envelope maps to paste fallback

`BuilderSearchPanel` gains `onDisabled?: () => void`. When the envelope is `{ ok: false, error: { code: "disabled" } }`, the panel calls `onDisabled` once per response and does **not** render its own fallback note or Retry (the panel unmounts in the same commit as the route flips mode, so an in-panel note would be dead UI). The deck route holds `searchDisabled` state; effective flag = `cardSearchEnabled && !searchDisabled`, fed into `visibleEditorMode` (initial loader value still governs first render). The route paste-branch Callout keys off the effective flag: unavailable note when `!effectiveEnabled`, Standard-only note when not Standard, and the invalid-paste note only when `parsedPaste.errors.length > 0`. Add a route/E2E test: disabled envelope (mocked fetch) flips to the paste editor showing the unavailable note with no visible Retry and no false invalid-paste message.

### F9 (fix): locked filter controls show effective text values

`BuilderFilterDialog` renders locked keys from `textFacets` (merged-set semantics like `FilterDialog.mergedSet`) for **every** control: set groups (category, trainerType, type, stage, mechanic, regulationMark, setId, weakness, resistance) show text values when locked; `hasAbility` checkbox shows `textFacets.hasAbility`; HP/retreat/attackCostCount ranges show text ranges; rarity Input shows `[...(textFacets.rarity ?? [])].join(", ")` when locked; Function group shows selectors from `textFacets.functions`. Export `isFacetAsserted` from `packages/logic/src/card-function/precedence.ts` and use it in both dialogs (remove the duplicated local asserts helpers in the builder dialog; update `FilterDialog.tsx` to use the shared helper).

### F10 (fix): Schema-decode `/api/card-search` query

Decode query with an Effect Schema at the route boundary: `mode` (`Schema.Literal("cards", "function")` with default `"cards"`), `limit` (`Schema.NumberFromString` piped to integer check 1..100, default 50), `q` (string, default `""`). `limit=25abc` fails decoding -> invalid envelope. Facet params continue through `parseSearchParams`. Non-standard `ruleset` still returns invalid before decoding facets.

### F11 (advisory): single-flight pool loads

`StandardCardPool.get` keeps an in-flight `Deferred` per cache key: concurrent first/TTL-expiry calls share one load. On failure the in-flight entry is deleted and nothing is cached, so all waiters receive the error and the next `get()` retries (matching today's retry-on-error behavior). `listStandard` and (when requested) `listBasicEnergy` run via `Effect.all` with unbounded concurrency; legal names load in parallel only for Standard — non-Standard derives names from the `listStandard` result and cannot parallelize that step. Tests assert one underlying load under concurrent `get()` calls, failure eviction (concurrent batch fails, subsequent `get()` reloads successfully, load count 2).

### F12 (fix): one printing-info mapping, slice before deriving

Extract `toPrintingInfo(card: CardSearchResult): CardPrintingInfo` into `packages/db/src/queries/printing-info.ts`, imported by both search services. `CardBuilderSearch` Cards mode sorts pairs first, slices to `limit`, and only then maps `toPrintingInfo` for returned rows. Test seam: `vi.mock` counting `derivePrintingIdentity` calls in `card-builder-search.test.ts` (partial mock of `@pokedojo/logic` preserving other exports), asserting calls equal returned rows when filtered count exceeds `limit`, plus service parity assertions already present.

### F13–F16 (fix): missing tests to add

- **F13:** Mount `BuilderSearchPanel` with mocked `fetch`: explicit submit only (typing/filter change issues no request), Cards request URL, Function materialized submit with unchanged `q`, re-parse on changed `q`, two consecutive filter submits retaining `t`/`v`, Clear search issuing no request and stale facets not resurrecting, mode switch clearing state, pending/empty/error states. Mount `BuilderFilterDialog`: regulation chips emit `h/i/j/none`, rarity comma input parses to exact Set values, locked keys render text values.
- **F14:** `/api/card-search` route tests for invalid mode, invalid limit (`25abc`, `0`, `101`), unavailable envelope, Function success with non-empty `textFacetsParams` round-trip (decode with `parseFacetParams(..., TEXT_PREFIX)`), status/`Cache-Control` assertions via the `data()` init. Deck loader flag test: mock `isEnabled` false -> loader returns `cardSearchEnabled: false` (mock `~/lib/feature-flags.server` in `workshop-deck-route.test.ts` with a hoisted flag toggle; existing tests keep the on path).
- **F15:** `buildMockDb` cards-collection `where` honors field/operator/value (so `energyType == "Normal"` is actually filtered and a wrong-reason pass is impossible) and `listBasicEnergy` error mapping is tested. Prints-mode test asserts exact order (not sorted) and limit slicing; builder-mode basic Energy inclusion test; builder singleton identity + TTL expiry for entries cache (fake clock advance) + error mapping to `CardBuilderSearchError` + nonstandard tag assertion; Cards limit/totalMatching case.
- **F16:** Route/E2E coverage: Discard and Cancel dialog paths and `beforeunload` (component or E2E), Standard->non-Standard preserves paste edits, back-to-Standard reparse gated on flag, Standard-invalid-paste Save/Save-and-continue, flag-off valid paste save creates one version, metadata-only save creates no new version through the draft, paste dirty-confirmation, Copy list clipboard payload (builder + paste), `BuilderDecklist` plus/minus/remove `onChange` payloads, comparator tails (setName/collector/docId, searchTokens-only match), readiness `isReady` true at 60 with basic Energy over 4 exempt and no violations. Extend `workshop.spec.ts` for Discard, paste-confirm, and validation warnings where unit mounting is impractical.

### F17 (fix): test hygiene

Basic-energy test uses explicit independent expectations for all eight symbol spellings (including `Basic {R} Energy`) and all eight type names in both forms, not iteration over the implementation's exported list; delete both vacuous `expect(vi).toBeDefined()` assertions.

## Code touchpoints (delta)

- `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`: `updateMetadata` paste preservation (F1), snapshot save + optimistic baseline (F2), discard intent reset (F6), paste-mode Copy list (F7), `searchDisabled` state wired to panel `onDisabled` and `visibleEditorMode` (F8).
- `apps/web/app/features/workshop/builder/BuilderSearchPanel.tsx`: direct fetch + abort + full envelope guard + mode/clear resets + disabled mapping (F3, F5, F8).
- `apps/web/app/features/workshop/DeckMetadataFields.tsx`: fully controlled derivation (F4).
- `apps/web/app/features/workshop/builder/BuilderFilterDialog.tsx`: effective locked values + shared asserts (F9).
- `packages/logic/src/card-function/precedence.ts`: export `isFacetAsserted`; `apps/web/app/features/card-search/FilterDialog.tsx` consumes it.
- `apps/web/app/routes/api.card-search.ts`: Schema query decoding (F10).
- `packages/db/src/queries/standard-card-pool.ts`: single-flight in-flight map + parallel loads (F11).
- `packages/db/src/queries/printing-info.ts` (new): shared `toPrintingInfo`; both search services import it; builder slices before deriving (F12).
- Tests: `builder-components.test.tsx` (panel/filter mounts, decklist row clicks, copy payload), `api-card-search-route.test.ts` (full envelope matrix), `workshop-deck-route.test.ts` (flag-off loader), `card-search-firestore.test.ts` (filter-honoring mock + error mapping), `card-function-search-live.test.ts` (prints order/limit, basic Energy in prints mode), `card-builder-search.test.ts` (singleton/TTL/errors/limit), `standard-card-pool.test.ts` (single-flight), logic tests (comparator tails, readiness at 60, `{R}` symbol), `workshop.spec.ts` (Discard, paste-confirm).

## Data and interface shapes (delta)

- Original shapes unchanged except: `CardFunctionSearchDeps` keeps `cards` (sparse) + `pool`; `CardPrintingInfo` mapping stays explicit; `/api/card-search` transport is direct fetch in the panel (route contract unchanged); `DeckMetadataValue` emission unchanged.
- New exports: `isFacetAsserted(value)` from `@pokedojo/logic`; `toPrintingInfo` stays internal to `@pokedojo/db`.

## Test cases (delta, in addition to original spec tests 1–25)

1. Ruleset switch Standard(builder, paste edited) -> non-Standard preserves paste edits; Save submits edited paste text.
2. Edit during in-flight save: submit save, edit decklist/metadata before completion, completion reseeds baseline from snapshot and live edits remain dirty (not marked saved); loader reseed does not overwrite them.
3. Clear search after a Function response: no request issued, facets stay cleared on next submit; mode switch Cards->Function does not fold Cards response; Clear search during an in-flight request aborts it, clears searching state immediately (no stuck spinner), and a late response does not resurrect results or facets.
4. Controlled `DeckMetadataFields` rerender with new `value` reflects new choices without remount; uncontrolled create form unchanged.
5. Panel: abort on unmount/new submit/mode switch (fake fetch records signals), latest-request guard (first request rejects `AbortError` after second submit: still searching, no fold, second response renders), mode buttons disabled while searching, malformed `ok:true` body renders unavailable Callout not a crash, disabled envelope calls `onDisabled` once and does not render its own note/Retry (route flips to paste with the unavailable Callout).
6. Discard resets intent: clean Standard deck after Discard renders builder, no false invalid-paste note.
7. Paste-mode Copy list copies paste text to clipboard (mocked `navigator.clipboard.writeText`).
8. Filter dialog locked controls render text values for a locked facet; `isFacetAsserted` shared helper tests (empty set unasserted).
9. `/api/card-search?limit=25abc` -> invalid envelope; `limit=0`/`101` invalid; Function success round-trips `textFacetsParams`.
10. Pool single-flight: two concurrent cold `get()` calls share one underlying load; parallel load counts stay 1 per source.
11. Builder Cards mode with >limit filtered rows derives printing only for sliced rows (`vi.mock` counting `derivePrintingIdentity` calls in `card-builder-search.test.ts`, asserting calls equal returned rows) and shared `toPrintingInfo` parity between services.
12. Panel/filter component tests and route/E2E additions listed under F13–F16 above, including Discard/Cancel, paste-confirm, Copy payload, row plus/minus/remove payloads, comparator tails, readiness at 60.

## Verification commands

- `pnpm --filter @pokedojo/logic test`
- `pnpm --filter @pokedojo/db test`
- `pnpm --filter web test`
- `bash scripts/with-firebase-emulators.sh pnpm --filter web test:e2e --project=workshop tests/e2e/workshop.spec.ts --workers=1`
- `pnpm lint && pnpm typecheck && pnpm test`
- `pnpm --filter web test:coverage`

## Docs and generated updates

- `docs/INDEX.md` already updated by the original implementation; no further change unless review round 2 requires it.
- This revision supersedes the original spec after it passes its spec challenge; the original spec's status is then set to `superseded` (frontmatter only).

## Rollback and stop points

- Roll back the fix commits on `feat/125-deck-builder-workshop`; no data migration is involved.
- Stop and return to planning if the direct-fetch amendment is rejected by the spec challenge (restore `useFetcher().load` and solve single-fetch E2E encoding instead), or if in-flight snapshot/baseline handling cannot keep edits-during-save dirty without a server-side draft.

## Open gaps

None.
