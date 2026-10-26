# Deck Ruleset + Format — Implementation Plan

Ticket: #501 · Spec: `docs/specs/2026-10-25-ruleset-format-model.md`

## Tasks

- [x] **Current and legacy deck schemas** — `packages/types/src/deck.ts`
  - `Deck` carries `ruleset: RulesetRef` and `format: string | null`.
  - `DeckSchema` is strict/current; `DeckReadSchema` is one normalization
    transform; `LegacyDeckFormatSchema` is read-only.
  - Ambiguous, missing-ruleset, and window-without-ruleset documents fail.
- [x] **Workshop create/save defaults** — `apps/web/app/features/workshop/mutations.ts`
  - New decks write Standard + no window; saves preserve stored metadata.
- [x] **Firestore legacy reads** — `packages/db/src/workspace/workspace-store-firestore.ts`
  - Single reads use `DeckReadSchema`; lists drop and warn.
- [x] **Bundle v3** — `apps/web/app/features/workshop/import-bundle.ts`
  - v3 strict current decks; v2 normalizes legacy decks; bad v3 aborts first.
- [x] **Fixture migration** — deck fixtures across db/logic/web.
- [x] **Verification**
  - `pnpm lint`
  - `pnpm typecheck`
  - `pnpm test`
  - `bash scripts/with-firebase-emulators.sh pnpm --filter @pokedojo/db test:integration`

## Out of scope

- Deck create/header form controls and metadata input validation (#503/#504).
- Backfilling Firestore decks.
- Snapshotting ruleset/format on `DeckVersion` or `Game`.
