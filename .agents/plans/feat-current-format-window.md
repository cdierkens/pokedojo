# Current Standard Format Window — Implementation Plan

Ticket: #502 · Spec: `docs/specs/2026-10-25-ruleset-format-model.md`

## Tasks

- [x] **Shared window schema** — `packages/types/src/format-window.ts`
  - `FormatWindowDocSchema` with ruleset, `BASE-LATEST` label, source URL,
    and a canonical ISO instant.
- [x] **Window status** — `packages/logic/src/format-window/`
  - `missing | available | stale`, 14-day inclusive freshness edge.
- [x] **Format-window pass** — `apps/ingest/src/transform/format-window/`
  - Newest `run_id` (or `ingested_at` fallback), consistent label, no catalog
    validation, no output for invalid/empty runs.
- [x] **Firestore sink** — writes `format_windows/standard` only when the pass
  emits a document; a failed write leaves the previous document.
- [x] **Pipeline wiring** — registry, transform handler, `useWatermark: false`,
  latest `meta_snapshot` input.
- [x] **Scheduler** — Pulumi Wednesday 13:00 UTC job after the Limitless meta run.
- [x] **Read service** — `FormatWindowQueries` live/in-memory layers; missing or
  malformed → `None`, read failure → typed Firestore error.
- [x] **Workshop loaders** — index and deck-detail fetch the window in parallel
  with existing work and degrade to missing on failure.
- [x] **Verification**
  - `pnpm lint`
  - `pnpm typecheck`
  - `pnpm test`

## Review follow-ups

- Fresh reviewer verdict: no Critical or Important blockers.
- Guarded `formatWindowStatus` against an invalid timestamp (returns `stale`, not
  `available`) and added coverage.
- Reused the shared `FormatWindowLabelSchema` instead of a third regex copy.
- Added a deck-detail route-loader test for the window and failure degradation.
- Logged when non-empty input produces no valid window.
- Documented `fetchedAt` as canonical `Date.toISOString()` and corrected the
  spec's manual-run recovery wording.

## Out of scope

- Deck form/header display and candidate windows (#503/#504).
- Catalog validation of the upstream label.
- Auto-selecting or mutating decks from a tracker hint (Spec 2).
