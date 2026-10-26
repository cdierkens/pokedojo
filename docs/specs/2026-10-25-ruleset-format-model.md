# Technical Spec — Ruleset and Format Model

**Date:** 2026-10-25 · **Status:** Approved · **Scope:** `packages/types`, `packages/logic`, `packages/db`, `apps/ingest`, `apps/web`
**Related:** `2026-10-12-tracker-log-sync.md`, `ptcg-decklist-tools/docs/specs/2026-10-23-decklist-identity.md`
**Vocabulary:** `CONTEXT.md` — Deck, DeckVersion, Game, Synced log, Format, Standard rotation

## Problem Statement

PokeDojo uses one word, **format**, for two different things. In the deck
model it means Standard, Expanded, or Unlimited. In the deck-tools world it
means the set window a player writes on a decklist, such as `TEF-30C`.

That collision is now visible:

- `DeckFormatSchema` is `standard | expanded | unlimited`, hardcoded to
  `standard` on every new deck, and never shown to the player.
- `Format` in the card/legality code is `standard | expanded | glc`; only
  Standard has a populated card pool.
- The ingest and matchup code already carries four different `formatWindow`
  shapes, including `2026-standard`, `2025/2026`, and a date range.
- A player cannot say “this deck is Standard, window `TEF-30C`.” The model
  stores a hardcoded ruleset, and the set window is lost.

The tracker is about to send an optional deck snapshot that contains both a
ruleset and a set window. If PokeDojo receives that without a clear model, it
will either store the ruleset where the window belongs or silently discard one
of them.

## Solution

Separate the two concepts everywhere:

- **Ruleset** — the legality dimension: Standard, Expanded, GLC, Unlimited, or
  a player-defined identifier such as `trial:2024-worlds-rematch`.
- **Format** — the advisory set window, labelled `BASE-LATEST` (`TEF-30C`), or
  `null` when not set.

A deck now carries both: `ruleset: RulesetRef` and `format: string | null`. The
deck create form and deck header expose both. New decks default to Standard and
the current Standard window. Changing the ruleset resets the format according
to the new ruleset. Changing format alone never creates a `DeckVersion`.

The current Standard window is ingested from Limitless’s existing `Format:`
label into Firestore. The web app reads that document; it never calls Limitless.
A missing or stale document degrades to “not set” or “last known,” never blocks
deck creation, and never fabricates a window.

Existing decks and v2 backups keep working through an explicit legacy decode.
Backups move to v3.

## User Stories

1. As a player, I want Standard, Expanded, GLC, and Unlimited called a
   **Ruleset**, so I know that choice is about legality, not a set window.
2. As a player, I want the set window called a **Format**, so it matches the
   `TEF-30C` label I see on Limitless and in deck checks.
3. As a player, I want a new deck to default to Standard and the current
   format, so I do not have to fill in two fields for a normal deck.
4. As a player, I want to change a deck’s ruleset to Expanded, GLC, or
   Unlimited, so the Workshop can track more than Standard decks.
5. As a player, I want the format to reset to the current window when I switch
   back to Standard, so I do not keep a stale or unrelated window.
6. As a player, I want the format cleared when I switch to a known
   non-Standard ruleset, so I cannot accidentally attach a Standard window to
   an Expanded deck.
7. As a player, I want to leave the format unset, so I can save a deck before I
   know which window it belongs to.
8. As a player, I want to choose a historical or custom window, so I can label
   an old deck or a deck for a special event.
9. As a player, I want the format picker to suggest windows that fit my saved
   decklist, so I do not have to remember set abbreviations.
10. As a player, I want the current window to be the first option, so the
    common case is one click.
11. As a player, I want to see a subtle “last checked” note when the current
    window is stale, so I know it may not reflect a very recent rotation.
12. As a player, I want deck creation and saving to work when the current
    window is missing, so an ingest failure never blocks my Workshop.
13. As a player, I want an explicit “current format unavailable” message rather
    than a made-up window, so I can tell the difference between “no window” and
    “we do not know.”
14. As a player, I want to use a custom ruleset for Trainer Trials or a
    one-off event, so I can track those decks without waiting for a code change.
15. As a player, I want a custom ruleset to keep the same identifier across
    decks, so my own stats can group them later.
16. As a player, I want to see my custom ruleset’s display name, so I can
    recognise it in the deck header and deck list.
17. As a player, I want changing only the ruleset or format not to create a new
    deck version, so my version history reflects decklist changes.
18. As a player, I want changing ruleset or format not to rewrite saved games,
    so past matches keep the context they were played in.
19. As a player, I want my existing decks to open and save without being
    recreated, so the vocabulary change costs me nothing.
20. As a player, I want my old v2 backup to import, so I do not lose data.
21. As a player, I want new backups to include ruleset and format, so a restore
    brings back the deck’s full identity.
22. As a player, I want the deck list and deck header to show ruleset and
    format, so I can scan my decks by scope.
23. As a player, I want card search to say “Ruleset” instead of “Format,” so
    the same word means the same thing across the Toolbelt.
24. As a player, I want old card-search links with `format=standard` to keep
    working, so bookmarks and shared links do not break.
25. As a developer, I want one `Ruleset` type and one `Format` concept, so I
    cannot accidentally pass a set window to a legality check.
26. As a developer, I want `unlimited` in the known ruleset set, so the known
    vocabulary is complete even before its card pool is populated.
27. As a developer, I want unknown ruleset identifiers to pass through, so a
    new trial ruleset does not require a schema migration.
28. As a developer, I want custom format labels validated by the decklist
    toolkit, so stored labels are canonical and set codes are real.
29. As a developer, I want the current window written only by ingest, so the
    web app keeps its “no external APIs” boundary.
30. As a developer, I want a missing current-window document to read as `null`,
    so absence is explicit rather than a fabricated default.
31. As a developer, I want a stale current-window document to keep its last
    known value, so a missed ingest run does not erase useful data.
32. As a developer, I want legacy deck documents decoded at the Firestore
    boundary, so old data is readable without a backfill.
33. As a developer, I want v2 bundles migrated and v3 bundles exported, so the
    backup contract is versioned and testable.
34. As a developer, I want explicit tagged errors for invalid rulesets and
    windows, so the web action can return field-level 400s rather than 500s.
35. As a developer, I want tests at the route-action, Firestore, bundle, and
    ingest seams, so the model change is covered where it can break.
36. As a developer, I want the decklist-tools catalog adapter to stay
    server-side, so the browser receives candidate labels, not the card
    catalog.
37. As a player, I want the format field disabled for known non-Standard
    rulesets, so I cannot set a meaningless window.
38. As a player, I want an existing deck’s stored format to survive edits even
    if the bundled catalog has not caught up with that set, so catalog lag does
    not corrupt my deck.

## Implementation Decisions

### 1. Vocabulary and ownership

- **Ruleset** is the legality dimension. Known ids:
  `standard`, `expanded`, `glc`, `unlimited`. Any other non-empty id is an
  **open ruleset** and passes through.
- **Format** is the set window label, `BASE-LATEST` (for example `TEF-30C`), or
  `null`. It is advisory scope, never legality.
- A ruleset reference is:

  ```ts
  interface RulesetRef {
    readonly id: string;          // known id or open id
    readonly label: string | null; // display label; known ids resolve canonically
  }
  ```

- The canonical known-id labels live in the shared types package, not in the
  web app, so schema decoding and UI display cannot disagree. Canonical labels
  are `Standard`, `Expanded`, `GLC`, and `Unlimited`.
- A helper resolves display text: known id → canonical label; open id → stored
  label, or the id itself when the label is absent. An open id never borrows a
  known label.
- The ruleset’s display label is metadata, not authority. A known id always
  wins over a supplied label.

### 2. Shared schemas (`@pokedojo/types`)

Add:

- `KNOWN_RULESET_IDS` and `KNOWN_RULESET_LABELS`.
- `KnownRulesetId`.
- `RulesetRefSchema`: a non-empty `id`, and `label` optional/nullable,
  defaulting to `null`; decode trims and canonicalises known ids.
- `FormatWindowDocSchema`: `{ ruleset: RulesetRef, label: string,
  sourceUrl: string, fetchedAt: string }`, with `fetchedAt` validated as a
  canonical `Date.toISOString()` instant.
- `DeckSchema` (current, strict): `Deck` with `ruleset: RulesetRef` and
  `format: string | null`.
- `DeckReadSchema` (current or legacy): a single normalization schema, not a
  union, so ambiguous documents fail instead of matching the wrong branch.
  It decodes to the current `Deck`.
- `LegacyDeckFormatSchema`: `standard | expanded | unlimited`, read-only. It is
  not part of any write path and the `DeckFormat` type is removed.

Remove `DeckFormat` from public exports. Keep the old literal schema only as an
input to `DeckReadSchema`.

### 3. Legacy deck decode

`DeckReadSchema` applies these rules in one transform:

- `ruleset` present:
  - decode it as `RulesetRef`;
  - `format` must be `null` or a window-shaped string;
  - if `format` is exactly `standard`, `expanded`, or `unlimited`, fail: this
    is an ambiguous document, not a valid new deck.
- `ruleset` absent:
  - `format` must be exactly `standard`, `expanded`, or `unlimited`;
  - map it to `ruleset: { id: format, label: canonical }` and `format: null`;
  - if `format` is `null` or window-shaped, fail: the ruleset cannot be
    inferred.
- Neither `ruleset` nor a legacy `format`: fail.

The Firestore workspace store reads decks through `DeckReadSchema` and writes
current `Deck` values. No backfill and no migration job. A read of an old deck
returns the new shape; the next save writes the new shape.

`DeckVersion` and `Game` are unchanged. A deck’s ruleset/format are **not**
snapshotted on `DeckVersion` or `Game`; the per-match context arrives later on
the Synced log’s deck hint.

### 4. Ruleset logic (`@pokedojo/logic`)

Rename the existing `format` module and symbols to `ruleset`:

| Before | After |
|---|---|
| `Format` | `Ruleset` |
| `FORMATS` | `RULESETS` |
| `FormatRules` | `RulesetRules` |
| `FORMAT_RULES` | `RULESET_RULES` |
| `POPULATED_FORMATS` | `POPULATED_RULESETS` |
| `FormatNotPopulatedError` | `RulesetNotPopulatedError` |
| `AuditFormat` | `AuditRuleset` |
| `AuditReport.format` | `AuditReport.ruleset` |
| `isLegalPrinting(card, format)` | `isLegalPrinting(card, ruleset)` |
| `legalNamesFor(cards, format)` | `legalNamesFor(cards, ruleset)` |

Add `unlimited` to `RULESETS` and `RULESET_RULES` with no banned names and no
regulation-mark floor. `POPULATED_RULESETS` remains `{ standard }`; known and
populated are deliberately different. Surfaces that search or index a card pool
must gate on `POPULATED_RULESETS`, not `RULESETS`, so Unlimited is known but not
offered as a populated search. `AuditRuleset` remains the audit-supported
subset (`standard | expanded`) and does not imply GLC or Unlimited audit
support.

Add pure helpers:

- `rulesetLabel(ref)` — canonical for known, stored label or id for open.
- `isKnownRuleset(id)`.
- `normalizeRulesetRef(input)` — trim, canonicalise known ids, preserve open
  ids and labels.
- `normalizeFormatLabel(input)` — shape-check and uppercase a window label;
  accepts an opaque upstream label without catalog validation.
- `parseCustomFormatLabel(input)` — wraps decklist-tools `parseFormatLabel`
  and returns a canonical label or a typed failure.
- `formatWindowStatus(doc, now)` — `missing`, `available`, or `stale`, with a
  14-day staleness threshold.
- `resetFormatOnRulesetChange(previous, next, currentFormat, currentWindow)` —
  the form’s default format selection after a ruleset change: current window for
  Standard, `null` for a known non-Standard ruleset, `currentFormat` for an open
  ruleset.
- `formatCandidates(decklist)` — converts the stored structured decklist to a
  decklist-tools normalized deck and returns `fittingWindows` labels. Any
  parse/normalize failure returns an empty list; it never blocks a save.
- `decklistsEqual(left, right)` — structured comparison used to decide whether
  a save needs a new `DeckVersion`.

`parseCustomFormatLabel` and `formatCandidates` are the only decklist-tools
consumers. The package is added to `@pokedojo/logic` only; `packages/types`
stays free of it.

### 5. Deck metadata resolution

Deck writes accept:

```ts
interface DeckMetadataInput {
  readonly format?: string | null;
  readonly ruleset: RulesetRef;
}
```

and resolve with the current window and, for edits, the previous deck:

- **Create, format field absent:** Standard → current window when available,
  otherwise `null`; an explicit empty value means “not set.” A non-Standard
  known ruleset → `null`. An open ruleset may carry a supplied window. The form
  seeds the current window, so the common case submits it explicitly.
- **Edit, ruleset changed to Standard:** the form resets to the current window;
  the server accepts whatever valid window is submitted. An empty value is an
  explicit “not set,” not a request to auto-fill.
- **Edit, ruleset changed to a known non-Standard ruleset:** force `format` to
  `null`, ignoring any stale submitted value.
- **Edit, ruleset changed to an open ruleset:** keep the supplied format, or
  `null`.
- **Edit, ruleset unchanged:** respect an explicit format, including “not set.”
- **Known non-Standard ruleset with a supplied window:** reject with
  `FormatNotAllowedError` when creating a deck or when the ruleset is
  unchanged. A ruleset change to a known non-Standard value clears the stale
  value instead.
- **New custom window:** validate with `parseCustomFormatLabel`; store the
  canonical label.
- **Existing stored window or the current window:** accept unchanged even if
  the bundled catalog does not yet know the set. This is the catalog-lag
  escape hatch.

Open ruleset writes require a trimmed, non-empty label and an id matching
`^[a-z0-9][a-z0-9:_-]*$` after lowercasing. Known ids never require a custom
label.

Saving a deck compares the incoming structured decklist with the current
version. If they are equal, update only deck metadata and `updatedAt`; do not
create a `DeckVersion` and do not change `currentVersionId`. If they differ,
create one new version as today. A ruleset/format-only save therefore leaves
version history untouched.

### 6. Current Standard window

The current window is an ingest-owned read model, not a web fetch and not a
constant.

**Ingest pipeline.** Add a `format-window` transformer:

- Input: latest `meta_snapshot` raw rows from the Limitless source.
- Group the rows by `run_id` (falling back to `ingested_at` when absent) and
  choose the newest run.
- Require one consistent, non-empty `format` label in that run matching
  `^[A-Z0-9]{2,3}-[A-Z0-9]+$`.
- Treat the label as an opaque upstream fact: **do not** validate set
  membership against the bundled decklist-tools catalog. Limitless may lead
  the catalog after a release.
- Emit at most one document:

  ```ts
  {
    ruleset: { id: "standard", label: "Standard" },
    label: "TEF-30C",
    sourceUrl: "https://limitlesstcg.com/decks",
    fetchedAt: "2026-10-22T00:00:00.000Z",
  }
  ```

- If the newest run has no valid label, emit nothing. The previous document
  stays in place; never write `null`, an empty string, or a guess.
- Sink to `format_windows/standard`. Schedule the pipeline after the weekly
  Limitless meta source; manual runs are allowed. A failed run leaves the last
  good document untouched.

**Read service.** Add `FormatWindowQueries` in `@pokedojo/db`:

```ts
interface FormatWindowQueries {
  readonly getCurrent: (
    rulesetId: string,
  ) => Effect.Effect<Option.Option<FormatWindowDoc>, FirestoreInfraError>;
}
```

- Live implementation reads `format_windows/{rulesetId}` and decodes with the
  Firestore drop-and-warn policy. Missing or malformed → `None`; a read
  failure → `FirestoreInfraError`.
- Layer: `FormatWindowQueriesLive` from `FirestoreClient`, plus
  `FormatWindowQueriesLayer` providing `FirestoreClientLive`, matching the
  archetype-profile query pattern. Tests provide an in-memory implementation.

**Web behavior.**

- The index loader and deck-detail loader fetch the current Standard window in
  parallel with their existing data. A query failure logs a warning and
  resolves to `None`; the page still renders.
- `formatWindowStatus` decides:
  - no doc → `missing`;
  - doc fetched within 14 days → `available`;
  - older doc → `stale`.
- Missing: show “Current format unavailable.” and treat the default format as
  `null`. Do not block create or save.
- Stale: keep the label selectable and show a muted “Last checked <date>” line.
  Do not show a critical callout.
- The browser receives only the current label, its status, its fetched-at date,
  and the candidate labels; it never imports the decklist-tools catalog.

### 7. Deck UI

The create form on the Workshop index and the deck header form both include:

- **Ruleset** — `Select` with Standard, Expanded, GLC, Unlimited, and Other.
  Other reveals an id field and a display-name field. Selecting a known id
  canonicalises the label.
- **Format** — `Select` with:
  1. the current window, marked as current;
  2. fitting candidate windows from the saved decklist, newest base first;
  3. the deck’s existing window, if it is not already listed;
  4. “Not set”;
  5. “Custom…” which reveals a validated `Input`.
- The current option is shown even when it is not a fitting candidate.
- For known non-Standard rulesets, the Format control is disabled and shows
  “Not set”; the server enforces the same rule.
- Changing Ruleset:
  - to Standard → current window when available, otherwise Not set;
  - to Expanded/GLC/Unlimited → Not set;
  - to an open ruleset → preserve the current selection.
- The deck header shows the ruleset and format as a compact line near the deck
  name, and the deck list row shows `Ruleset · Format` when a format is set.
- Missing current window → muted “Current format unavailable.”
- Stale current window → muted “Last checked <date>.”
- Candidate windows reflect the saved current version, not unsaved textarea
  content. After a save that changes the decklist, the loader recomputes them.
- Every control uses `@pokedojo/ui` primitives (`Select`, `Input`, `Field`,
  `Button`, `Callout`, `Badge`). No raw form controls.
- Submit buttons use `isLoading`; inline field errors use the `Field` error
  slot; a failed save shows an inline `Callout`.

### 8. Backup bundle v3

- `ExportBundleData.version` becomes `3`.
- Export writes current `Deck` values, `DeckVersion`s, `Game`s, and
  `exportedAt`.
- Import accepts either:
  - v3 with strict current decks;
  - v2 with `DeckReadSchema`, which maps the old `format` enum to `ruleset`
    and sets `format: null`.
- A v3 bundle containing a legacy-shaped deck fails as unprocessable; a v3
  bundle must carry the current shape.
- The union is decoded before any write, so a malformed deck aborts the whole
  import as it does today.
- `migrateDeckVersion` still handles text-only versions.
- Import summary, duplicate handling, and route status mapping stay unchanged.

### 9. Vocabulary migration

- Rename the logic module and all consumers from `format` to `ruleset` where
  the value is a legality dimension. Fields that already mean a set window
  (`formatWindow` in archetype profiles, matchup baselines, deck audit, and
  ingest) keep that name.
- Rename `CardFunctionQuery.format` to `ruleset` and update card search,
  db search, CLI, and ingest callers. The CLI gains `--ruleset`; `--format`
  remains a compatibility alias for existing scripts.
- Card search’s canonical URL parameter becomes `ruleset`. `parseSearchParams`
  reads `ruleset` first and falls back to `format` for existing links;
  generated URLs always use `ruleset`. The visible label becomes “Ruleset.”
- Internal ingest handlers that accept a ruleset body field rename it to
  `ruleset` and keep `format` as a compatibility alias for existing scripts.
- Raw BigQuery metadata keeps its upstream `format` key: it is the label
  Limitless printed, not a PokeDojo domain field. Do not rewrite historical
  rows.
- No user-facing copy calls a ruleset a “format” or a set window a “ruleset.”

### 10. Errors

New tagged errors in the deck-metadata module in `@pokedojo/logic`:

- `InvalidRulesetError` — open ruleset id or label is missing/invalid.
- `InvalidFormatWindowError` — a new custom window fails decklist-tools
  validation; carries the input and reason.
- `FormatNotAllowedError` — a window was supplied for a known non-Standard
  ruleset.
- `RulesetNotPopulatedError` — renamed from `FormatNotPopulatedError`; remains
  the card-search/indexer error for rulesets without a populated pool.

The web action maps these to a 400 with a field-level message. Current-window
absence is not an error. Firestore read failures are logged and degrade to
missing; they do not fail the deck page.

### 11. Module plan and layers

| Package / app | Module responsibility |
|---|---|
| `packages/types` | `RulesetRefSchema`, known ids/labels, `DeckSchema`, `DeckReadSchema`, `FormatWindowDocSchema`; remove `DeckFormat` |
| `packages/logic` | `ruleset` rules/helpers; `format-window` status and candidates; deck metadata resolution; decklist-tools adapter |
| `packages/db` | `DeckReadSchema` in the workspace store; `FormatWindowQueries` interface, Firestore implementation, layers |
| `apps/ingest` | `format-window` pass, sink, pipeline; handler wiring; ruleset renames in indexer/handlers |
| `apps/web` | deck metadata decoding in create/save actions; current-window loaders; create/header form controls; bundle v3; card-search URL and label rename |
| `packages/ui` | No new primitive expected; use the existing `Select`, `Input`, `Field`, `Button`, `Callout`, `Badge` |

Layer plan:

- `FormatWindowQueriesLive` = `Layer.effect(FormatWindowQueries, …)` from
  `FirestoreClient`.
- `FormatWindowQueriesLayer` = `Layer.provide(FormatWindowQueriesLive,
  FirestoreClientLive)`.
- Web loaders/actions provide `FormatWindowQueriesLayer`; tests provide an
  in-memory `FormatWindowQueries` layer.
- Ingest provides the pipeline’s Firestore sink from `FirestoreClient` in the
  transform handler, matching the existing matchup/newsletter wiring.

No new feature flag. The model change ships with the Workshop.

## Testing Decisions

A good test exercises external behavior at an existing boundary: a route
action, a store, a bundle importer, or a pipeline. Tests should not assert
private helper calls or component internals.

### Primary seams

1. **Deck lifecycle — Workshop route actions.** Extend the existing
   route-action suite, which already drives the real actions with in-memory
   stores. Cover:
   - create with explicit ruleset/format;
   - create defaults to Standard + current window when the format field is
     absent;
   - create with an explicit empty format stays `null`;
   - create when the current window is missing → Standard + `null`;
   - edit ruleset/format;
   - switching to Standard with the form’s current-window value saves it;
   - switching to Standard with an explicit “not set” keeps `null`;
   - switching to Expanded/GLC/Unlimited clears the format, even if the
     submitted form still carries the old window;
   - creating an Expanded/GLC/Unlimited deck with a window is rejected;
   - a supplied window on an unchanged non-Standard deck is rejected;
   - an invalid custom window is rejected with a field-level 400;
   - an open ruleset with id + label is accepted;
   - a metadata-only save does not add a `DeckVersion`;
   - a decklist change still adds exactly one.
   Prior art: the existing create/save/delete action tests.

2. **Deck persistence — Firestore emulator.** Extend the workspace-store
   emulator suite. Cover:
   - a raw old document with `format: "standard"` reads as Standard + `null`;
   - a raw current document round-trips ruleset + window;
   - a single read of a document with both `ruleset` and `format: "standard"`
     fails with `WorkspaceStoreError` instead of guessing;
   - a single read of a document with neither fails the same way;
   - a list read drops and warns on either ambiguous shape.
   Prior art: the existing legacy deck/version emulator tests.

3. **Bundle import/export.** Extend the existing bundle suite. Cover:
   - a v2 bundle with old deck shapes imports as ruleset + `null`;
   - a v3 bundle round-trips ruleset + window;
   - exported bundles declare version 3;
   - a v3 bundle with a legacy deck is rejected;
   - malformed decks still abort the import.
   Prior art: the existing v2/modern bundle tests.

4. **Current window ingest — transformer pass + sink.** Test the pass as a
   pure function over `RawItemRow[]`:
   - newest run’s label wins;
   - newer empty/invalid run does not overwrite a previous good value;
   - an unknown-to-catalog set label is still accepted;
   - no valid label → empty output.
   Test the sink writes `format_windows/standard` only when output exists, and
   leaves the previous document on a failed write. Prior art: the existing
   matchup-baseline pass tests and in-memory sink.

5. **Current window read — Firestore query.** Unit-test
   `FormatWindowQueries.getCurrent` with a mocked Firestore (or emulator):
   - present document decodes;
   - missing → `None`;
   - malformed → `None` with a warning;
   - read failure → `FirestoreInfraError`.
   Prior art: the archetype-profile Firestore query tests.

### Supporting seams

6. **Ruleset + window logic.** Rename and extend the existing ruleset-logic
   tests. Cover:
   - `RULESETS` includes Unlimited; `unlimited` is legal for any printing;
   - `POPULATED_RULESETS` remains Standard-only;
   - known labels are canonical; open labels are preserved;
   - `formatWindowStatus` reports missing/available/stale at the 14-day edge;
   - `resetFormatOnRulesetChange` picks current for Standard, `null` for a
     known non-Standard ruleset, and preserves the value for an open ruleset;
   - `parseCustomFormatLabel` accepts canonical and historical labels and
     rejects unknown sets;
   - `formatCandidates` returns candidates for a known decklist and an empty
     list for an unknown/empty one.
7. **Rename safety.** No new behavioral test. `pnpm typecheck`, lint, and the
   full suite are the gate. A repository-wide search for the old `Format`
   ruleset symbols must come back clean outside the legacy decoder and raw
   upstream fields.

### Not tested through components

The form controls are thin compositions of primitives. Their behavior is
covered by the route-action tests plus the existing UI primitive tests. Do not
add a component test that asserts a `<select>` option order; assert the action
result instead.

## Out of Scope

- Enforcing Expanded, GLC, Unlimited, or Trainer Trials deck-building rules.
- Populating card pools or search indexes for any ruleset beyond Standard.
- Normalizing the four existing `formatWindow` string shapes in archetype
  profiles, matchup baselines, or deck audit.
- Adding a ruleset/format snapshot to `DeckVersion` or `Game`.
- Auto-creating, auto-assigning, preselecting, or sorting decks from a tracker
  deck hint. That is Spec 2.
- Receiving or displaying the tracker’s `deck` payload. That is Spec 2.
- Tracker-side ruleset UI or payload changes.
- Backfilling existing Firestore decks.
- Deleting legacy fields or old bundles.
- A new feature flag.
- Changing deck identity, hashing, or lineage.

## Acceptance Criteria

- A new deck is Standard with the current window when available, and Standard
  with no window when unavailable.
- The create form and deck header both show Ruleset and Format; the format
  picker offers current, fitting, existing, not-set, and custom options.
- Switching to Expanded/GLC/Unlimited clears the format; switching to Standard
  restores the current window when available.
- A custom window is canonicalised when valid and rejected with a 400 when not.
- An open ruleset with a stable id and label saves and displays correctly.
- Changing only ruleset or format does not add a `DeckVersion`; changing the
  decklist adds exactly one.
- Old Firestore decks and v2 bundles decode without a backfill; v3 exports
  carry the new shape.
- The current window is written only by ingest and read by the web app; a
  missing or stale document never blocks a deck save.
- Card search and other ruleset surfaces use the new vocabulary, while old
  `format=` links still parse.
- `pnpm lint`, `pnpm typecheck`, and `pnpm test` pass; no ruleset `Format` type
  remains.

## Further Notes

### Risks

- **30th Celebration reprints.** Some cards in the `TEF-30C` window are not
  Standard-legal. The window stays advisory; Standard legality remains the
  regulation-mark rule.
- **Delta Reign.** Official release is 2026-11-06, TCG Live receives it
  2026-11-05, and tournament legality is 2026-11-20. Limitless should move to
  `TEF-DLR` around the last date. The ingest pass accepts the label even if the
  bundled catalog has not shipped the set yet; `fittingWindows` may be empty
  until the catalog catches up.
- **Trainer Trials.** The official schedule rotates and the historical card
  pools are not a fixed enum. Open ruleset ids must pass through; do not
  validate them against a known list.
- **Legacy collision.** Old documents and v2 bundles use `format` as the
  ruleset. The single normalization schema must reject ambiguous documents, not
  guess.
- **Catalog size.** The decklist-tools catalog is imported only by server-side
  logic. Keep candidate computation in loaders; do not import the catalog into
  client components.
- **Current-window watermark.** The `format-window` pipeline must run after the
  Limitless meta source. A plain manual run is the recovery path if a scheduled
  run is missed; it re-reads the latest rows. A skipped run must not clear the
  last good document.

### Sources

- Limitless current window: `https://limitlesstcg.com/decks` (`Format:
  TEF-30C`).
- 2026 Standard rotation:
  `https://www.pokemon.com/us/news/2026-pokemon-tcg-standard-format-rotation-announcement`.
- Delta Reign release and legality:
  `https://www.pokemon.com/us/pokemon-tcg/mega-evolution-delta-reign`.
- Decklist/window design:
  `ptcg-decklist-tools/docs/specs/2026-10-23-decklist-identity.md`.
- Tracker sync contract: `2026-10-12-tracker-log-sync.md`.
