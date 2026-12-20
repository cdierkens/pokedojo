---
title: Decklist parser digit-leading set codes and parse errors plan
status: shipped
date: 2026-12-20
---

# Decklist parser digit-leading set codes and parse errors plan

## Source

- Spec: `docs/specs/2026-12-20-decklist-digit-set-codes.md`
- Brief: `docs/briefs/2026-12-20-decklist-digit-set-codes.md`
- Challenge: `docs/reports/challenge-artifact-plan-2026-12-20-decklist-digit-set-codes-round-2.report.json` (pass, round 2)

## Approach and decisions

Implement the active spec with four vertical slices. The first slice changes the pure parser and proves the end-to-end result in Deck Legality Check, then each later slice updates one user-facing family of callers: Workshop saves, legacy migration, then Deck Identity Radar and article decklists. This order lets each slice ship independently and keeps the parser change from landing without at least one validated consumer.

Chosen approach:

- Extend `ParsedDecklist` with required `errors: readonly DecklistParseError[]`, keep `parseDecklist` synchronous and pure, and use the existing `DecklistParseError` shape.
- Accept set-code tokens matching `[A-Za-z0-9]{2,}` with at least one ASCII letter; preserve the existing collector-number grammar. This accepts `30C` and mixed digit/letter codes while rejecting all-digit tokens and leaving colon gallery codes out of scope.
- Report every non-empty line the parser cannot place, including valid card lines before the first section header. Blank lines, recognized section headers, valid `Total Cards: N` footers, and valid card lines inside a section remain accepted.
- Let strict callers reject input when `errors` is non-empty: Workshop `saveDeck`, Deck Legality Check, and Deck Identity Radar. Add `InvalidDecklistError` in `packages/logic` so `saveDeck` can carry the diagnostics in its Effect error union. `migrateDeckVersion` wraps parse failures in its existing `DeckVersionMigrationError`. Article rendering stays partial and non-throwing; all authored article fenced decklists must parse with zero errors.
- Keep decklist-tools out of `packages/logic/src/decklist/parser.ts`; only `formatCandidates` and `parseCustomFormatLabel` consume it.

Material user decisions are recorded in the active spec: `30C` grammar, strict caller rejection, no headerless implicit section, existing MDX card-ref grammar out of scope, and no new dependency.

## Rejected alternatives

- **Returning a Result wrapper or throwing from `parseDecklist`:** rejected because callers such as article rendering need partial valid entries and diagnostics without exception control flow, and the parser's synchronous pure contract already has many callers.
- **Leaving unrecognized lines as warnings while still returning partial results to strict callers:** rejected because Workshop save, Deck Check, and Deck Audit would silently analyze or persist incomplete decks. ADR 0008 expects expected user-input failures to return inline action data.
- **Treating card lines before a section header as an implicit `unknown` section:** rejected because the local `DecklistSectionType` is only `"Energy" | "Pokémon" | "Trainer"` and TCG Live export format includes section headers. `decklist-tools` keeps an `unknown` section for other paste formats, which is not this parser's contract.
- **Importing `@dierkens.dev/ptcg-decklist-tools` into `decklist/parser.ts` for the grammar:** rejected by the approved format-model spec's two-consumer boundary; changing that boundary would require H5 routing.
- **Extending `MARKDOWN_CARD_REF_RE` in `extractDecklistRefs.ts`:** rejected as separate follow-up scope for authored MDX `<Card>` and `<CardStrip>` refs.

## Repo facts

- `packages/logic/src/decklist/parser.ts:31` currently uses `CARD_LINE_RE = /^(\d+)\s+(.+)\s+([A-Z][A-Za-z0-9]+)\s+([A-Z0-9]*[0-9][A-Z0-9]*)$/`, and lines 53-87 silently ignore non-matching lines and card lines when `currentType === null` (guard at line 84). `packages/logic/src/decklist/types.ts:44-51` defines `ParsedDecklist` without errors; lines 20-28 already define `DecklistParseError` with `line`, `message`, and `rawLine`, exported from `packages/logic/src/decklist/index.ts:5-11` but unused.
- Local `tsx` repro on 2026-12-20 confirmed `4 Exeggcute 30C 1` disappears while `1 Ultra Ball SVI 196` survives, and `4 Exeggcute SVI 1` before a header is dropped.
- `packages/logic/src/decklist/parser.test.ts:271-275` currently asserts that `2 Boss's Orders PAL` produces zero entries and must become an error test. `packages/logic/src/decklist/serialize.ts:14-42` defines `serializeDecklist` and `:48-54` defines `toDecklist`; `serialize.test.ts` checks round-tripping.
- `ParsedDecklist` object literals exist in production `packages/logic/src/deck-audit/overlay.ts:59-68` and test fixtures in `packages/logic/src/deck-audit/{scorer,matcher,auditor,orphans}.test.ts`; all need `errors: []` once the field is required.
- `packages/logic/src/decklist/migration.ts:54` parses legacy `decklistText`; `DeckVersionMigrationError` is defined at lines 13-17. `apps/web/app/features/workshop/import-bundle.ts:93` migrates versions during bundle import, and `apps/web/app/routes/toolbelt.workshop._index.tsx:116-122` maps `DeckVersionMigrationError` to the existing generic unprocessable message.
- `apps/web/app/features/workshop/mutations.ts:215-247` defines `saveDeck` with error union `FormatNotAllowedError | InvalidFormatWindowError | InvalidRulesetError | WorkshopNotFoundError | WorkspaceStoreError`, parses `input.decklistText`, and compares `roundTripped` with `incomingDecklist`. `apps/web/app/features/workshop/mutations.test.ts:225-271` already stores a `30C` Exeggcute version and checks no new version on an unchanged round trip.
- The Workshop route action maps domain errors in `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx:156-164`; `DeckForm` reads `saveError` and `saveField` at lines 398-402, renders field errors at line 436, and wraps the decklist textarea at lines 447-454. `apps/web/app/lib/workshop.server.ts:14-16` defines `ActionField` and `:78-97` defines `failure()` and `FAILURE_STATUS` (`invalid` maps to HTTP 400). ADR 0008 (`docs/adr/0008-server-verified-identity-and-workspace-writes.md:43-48`) requires inline expected-failure action data while infra failures reach `ErrorBoundary`.
- Existing route action tests use `@vitest-environment node`, mock identity and DB layers, and call exported route actions (`apps/web/app/features/workshop/route-actions.test.ts:1-172` for helpers and `:430-615` for deck action tests; `apps/web/app/features/tracker-sync/api-battle-logs-route.test.ts:1-140`). Playwright workshop coverage lives in `apps/web/tests/e2e/workshop.spec.ts`; CI runs it under emulators via `bash scripts/with-firebase-emulators.sh pnpm --filter web test:e2e --project=workshop` (`.github/workflows/ci.yml:132`).
- `apps/web/app/routes/toolbelt.deck-check.tsx:106-113,168-180` parses before resolving cards and currently errors only when `parsed.sections.length === 0`; it has no route test file today. `apps/web/app/routes/toolbelt.deck-audit.tsx:46-53` parses before calling `auditDeck` and also has no route test today.
- Article fenced decklist handling is `apps/web/app/routes/articles.$slug.tsx:54,133` and `apps/web/app/features/decklist/extractDecklistRefs.ts:27-37`. The only committed fenced article decklist is `apps/web/app/content/articles/n-s-zoroark-ex-deck-guide.mdx:65-98`. Existing MDX ref tests live in `apps/web/app/features/decklist/extractDecklistRefs.test.ts:52-71`.
- `packages/logic/src/format-window/candidates.ts:3,28-40` is the only code importing `@dierkens.dev/ptcg-decklist-tools` besides `packages/logic/src/deck-metadata/format-label.ts:1`. `packages/logic/src/format-window/candidates.test.ts:17-24` expects `TEF-30C` first for its TEF fixture; a local `tsx` check on 2026-12-20 gave `30C-30C` first for a `30C` card decklist. `docs/specs/2026-10-25-ruleset-format-model.md:247-255` names `parseCustomFormatLabel` and `formatCandidates` as the only consumers.
- `CONTEXT.md:167-168,205` defines live code and deck export format and cites `30C`; ADR 0009 (`docs/adr/0009-tcgdex-id-as-card-key.md:8-16,24-33,66-69`) documents `30C` mapping to `30th` and `30th-c` and the parent-prefix rule. `packages/logic` is pure and Effect-TS is mandatory for side effects (`AGENTS.md:5-13`); `packages/ui` `Field` supports an `error` slot (`packages/ui/src/components/Field.tsx:6-10,20-35`).
- Verification baseline: current `main` HEAD is `f433628a`; CI run `50647057489` for that SHA reported Set Catalog Drift, Type Check, and Lint success with Unit Tests and E2E still in progress when checked. The prior completed main run on `55b08be1` succeeded. This checkout's local install predates `55b08be1` adding `vitest` to `scripts/package.json`, so run `pnpm install --frozen-lockfile` (fresh worktree setup) before local verification commands.

## Slices

### Slice 1: Parse 30C decklists and reject malformed lines in Deck Legality Check

- **Value:** A visitor pasting a `30C` decklist into Deck Legality Check sees the card included in results, while a malformed or headerless line returns an inline error naming the line instead of a misleading partial check. The pure parser now exposes `errors` for all later callers.
- **Scope:** Add `errors` to `ParsedDecklist`, implement digit-leading set-code grammar and per-line parse errors in `parseDecklist`, update all `ParsedDecklist` literals and parser/serialization tests, add a `30C` fixture to `formatCandidates` tests while keeping the TEF expectation, and update Deck Legality Check's action to reject non-empty parse errors before the existing empty-sections guard and before card lookups. Excludes Workshop, Deck Audit, migration, and article changes.
- **Touches:** `packages/logic/src/decklist/types.ts`, `packages/logic/src/decklist/parser.ts`, `packages/logic/src/deck-audit/overlay.ts`, `packages/logic/src/deck-audit/*.test.ts`, `packages/logic/src/decklist/parser.test.ts`, `packages/logic/src/decklist/serialize.test.ts`, `packages/logic/src/format-window/candidates.test.ts`, `apps/web/app/routes/toolbelt.deck-check.tsx`, new `apps/web/app/features/deck-check/deck-check-route.test.ts` (follow route-action mock patterns).
- **Acceptance criteria:** Spec requirements 1-9, 14, 17, and 18; acceptance criteria for `30C` parse, all-digit rejection, headerless/unparsed errors with 1-based line and `rawLine`, preserved existing fixtures, round-trip, and `formatCandidates` TEF/30C expectations; deck-check malformed input (including headerless `4 Exeggcute SVI 1`) returns inline error with line/rawLine and no card lookup, and valid `30C` input includes the card.
- **Verification:** `pnpm --filter @pokedojo/logic test -- src/decklist/parser.test.ts src/decklist/serialize.test.ts src/format-window/candidates.test.ts`; `pnpm --filter @pokedojo/logic test`; `pnpm --filter @pokedojo/logic typecheck`; `pnpm --filter web test -- app/features/deck-check/deck-check-route.test.ts`; `pnpm typecheck`; `pnpm lint`; expected all pass and no `@dierkens.dev/ptcg-decklist-tools` import in `parser.ts` (grep check).
- **Docs updates:** Add the `docs/specs/2026-12-20-decklist-digit-set-codes.md` row to `docs/INDEX.md` Technical Specs table (per `docs/INDEX.md:256`).
- **Depends on:** None.
- **Rollback or stop:** Revert the slice commit(s). Stop if a parser test needs headerless implicit sections or colon codes, since those contradict the active spec and need a spec change.

### Slice 2: Preserve 30C and reject malformed input in Workshop saves

- **Value:** A Workshop player saving a `30C` decklist creates a version that preserves the card. Pasting a malformed decklist shows an inline error on the decklist field with HTTP 400 action data, and no deck or version is written.
- **Scope:** Add `InvalidDecklistError` in `packages/logic`, include it in `saveDeck`'s error union, check parser errors before writing, extend `ActionField` with `decklistText`, map the error in the Workshop deck route action, show it on the decklist `Field`, and add mutation, route-action, and E2E coverage. Excludes migration and article behavior.
- **Touches:** new `packages/logic/src/decklist/errors.ts`, `packages/logic/src/decklist/index.ts`, `apps/web/app/features/workshop/mutations.ts`, `apps/web/app/features/workshop/mutations.test.ts`, `apps/web/app/lib/workshop.server.ts`, `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`, `apps/web/app/features/workshop/route-actions.test.ts`, `apps/web/tests/e2e/workshop.spec.ts`.
- **Acceptance criteria:** Spec requirements 11-13 and acceptance criteria for `InvalidDecklistError`, no writes on malformed input, preserved `30C` version creation, action status 400 `field: "decklistText"` with line details, and the deck form rendering the error. Existing metadata-only no-version behavior and the existing `30C` round-trip test still pass.
- **Verification:** `pnpm --filter web test -- app/features/workshop/mutations.test.ts app/features/workshop/route-actions.test.ts`; `pnpm --filter web typecheck`; `pnpm --filter @pokedojo/logic test`; `pnpm typecheck`; `pnpm lint`; Playwright workshop slice `bash scripts/with-firebase-emulators.sh pnpm --filter web test:e2e --project=workshop` (or CI equivalent) asserts the inline decklist error and unchanged version count.
- **Docs updates:** None.
- **Depends on:** Slice 1.
- **Rollback or stop:** Revert slice changes; `InvalidDecklistError` and `ActionField` addition are local. Stop if UI error display requires changing shared `Field` or form primitives beyond using the existing `error` prop, or if the E2E setup cannot exercise the error deterministically.

### Slice 3: Preserve 30C and fail explicitly in legacy version migration

- **Value:** Importing or lazily migrating a legacy version with a `30C` `decklistText` preserves the card; malformed legacy text fails explicitly instead of silently dropping lines.
- **Scope:** Check `parseDecklist(...).errors` in `migrateDeckVersion` and fail with `DeckVersionMigrationError` naming the first offending line; add migration tests and an import-bundle test for clean `30C` legacy text. The Workshop importer keeps its existing generic unprocessable failure for `DeckVersionMigrationError`. Excludes parser and Workshop save changes.
- **Touches:** `packages/logic/src/decklist/migration.ts`, `packages/logic/src/decklist/migration.test.ts`, `apps/web/app/features/workshop/import-bundle.test.ts` (existing legacy fixture is at line 51; add a `30C` case and malformed legacy error case).
- **Acceptance criteria:** Spec requirement 10 and acceptance criterion for `30C` legacy migration and malformed legacy text. `migrateDeckVersion` returns `DeckVersionMigrationError` with line information and writes/decodes no dropped version.
- **Verification:** `pnpm --filter @pokedojo/logic test -- src/decklist/migration.test.ts`; `pnpm --filter web test -- app/features/workshop/import-bundle.test.ts`; `pnpm --filter @pokedojo/logic test`; `pnpm typecheck`; `pnpm lint`.
- **Docs updates:** None.
- **Depends on:** Slice 1.
- **Rollback or stop:** Revert migration changes. Stop if sampled legacy documents would need a lenient migration policy; that is a product/spec decision, not an implementation detail.

### Slice 4: Surface parse errors in Deck Identity Radar and guard article decklists

- **Value:** A visitor pasting malformed text into Deck Identity Radar gets an inline error naming the line and no audit runs. Article decklists and card ref extraction keep rendering valid entries without throwing, and a content test ensures every committed fenced article decklist parses cleanly.
- **Scope:** Add parse-error rejection before the existing empty-sections guard and before `auditDeck` in Deck Identity Radar, and add route-action tests for malformed/headerless input and valid `30C` input reaching `auditDeck` or results; extend `extractDecklistRefs.test.ts` with a malformed-fence no-throw test and a scan of every ` ```decklist ` fence under `apps/web/app/content/articles` asserting `errors: []`. No change to `MARKDOWN_CARD_REF_RE` or article content unless the content test finds an authored error.
- **Touches:** `apps/web/app/routes/toolbelt.deck-audit.tsx`, new `apps/web/app/features/deck-audit/deck-audit-route.test.ts`, `apps/web/app/features/decklist/extractDecklistRefs.test.ts`, `apps/web/app/content/articles/n-s-zoroark-ex-deck-guide.mdx` only if the guard test fails.
- **Acceptance criteria:** Spec requirements 15-16 and criteria for Deck Identity Radar inline error with line/rawLine and no audit call on malformed input including headerless decks, valid `30C` input reaching `auditDeck` or results, article fence zero-error scan, and extract/rendering non-throw behavior.
- **Verification:** `pnpm --filter web test -- app/features/deck-audit/deck-audit-route.test.ts app/features/decklist/extractDecklistRefs.test.ts`; `pnpm --filter web test`; `pnpm --filter @pokedojo/logic test`; `pnpm typecheck`; `pnpm lint`; full `pnpm test` before integration.
- **Docs updates:** Update `docs/INDEX.md` Open Issues table only if the change closes issue #511 during integration; otherwise `None`.
- **Depends on:** Slice 1 (and follows slices 2-3 by order).
- **Rollback or stop:** Revert this slice; the parser and Workshop slices remain usable. Stop if the article fence scan finds authored decklists with lines that fail the new parser and the content owner wants lenient parsing; fix content only if clearly a malformed fence, otherwise escalate.

## Risks and stop points

- **Stricter parser rejects previously tolerated junk.** Notes, deck titles, or malformed card lines mixed into pasted exports now produce errors instead of partial results. This is the requested behavior; stop if product wants a tolerant mode, which would need a spec change.
- **No production scan of legacy `decklistText` documents was performed.** Some legacy documents may now fail migration instead of dropping lines; existing Firestore list paths drop malformed docs with a warning and single reads fail explicitly (`packages/db/src/workspace/workspace-store-firestore.ts:43-71`). Validate sampled documents or emulator fixtures before deploy; stop if corrupt documents need a new migration policy.
- **Callers could ignore `errors`.** The required field makes diagnostics visible but does not force compile-time checks at every call site. Route-action and mutation tests must assert no writes, results, or card/audit lookups on parse errors.
- **Decklist-tools boundary.** Importing decklist-tools into `parser.ts` would break the approved format-model spec's two-consumer constraint and require H5. Stop if implementation proposes that route.
- **Rollback caveat after `30C` saves.** Continuing 30C entries remain in structured versions, but the old parser drops them on the next round-trip comparison or save. Export affected decks before rollback.
- **Stored decks already truncated by the old parser cannot be recovered.** No backfill is possible from structured snapshots; this is recorded as a spec non-goal.

## Out of scope

- Colon-containing gallery ref syntax and broader decklist-tools paste normalization.
- Importing `@dierkens.dev/ptcg-decklist-tools` into `packages/logic/src/decklist/parser.ts` or adding another decklist-tools consumer.
- Changing MDX `<Card ref>` / `<CardStrip refs>` parsing in `extractDecklistRefs.ts` (`MARKDOWN_CARD_REF_RE` still rejects `30C-1`).
- Changing card identity or legality resolution for `30C` (ADR 0009 parent-prefix behavior).
- The separate ingestion transcript parser in `apps/ingest/src/transform/decision-trainer/decklist-parser.ts`.
- Localized section headers, headerless implicit sections, or new section types.
- Backfilling or recovering lines already lost from stored `DeckVersion` snapshots.
