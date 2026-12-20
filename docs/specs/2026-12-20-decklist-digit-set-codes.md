---
title: Decklist parser accepts digit-leading set codes and reports parse errors
status: shipped
date: 2026-12-20
---

# Decklist parser accepts digit-leading set codes and reports parse errors

## Problem

`parseDecklist` in `packages/logic/src/decklist/parser.ts` only accepts a set code that starts with an uppercase ASCII letter (`CARD_LINE_RE` at line 31 uses `[A-Z][A-Za-z0-9]+`). TCG Live set codes can start with a digit. A pasted or imported line such as `4 Exeggcute 30C 1` fails that regex and is silently dropped. The parser also silently drops valid card lines that appear before a section header because entries are only pushed when `currentType !== null` (`parser.ts:83-86`).

The failure reaches current user and content surfaces:

- Workshop saves and version comparison use `toDecklist(parseDecklist(input.decklistText))` (`apps/web/app/features/workshop/mutations.ts:239-247`), so `30C` cards vanish from saved versions.
- Deck Legality Check parses pasted text and computes totals from parsed entries (`apps/web/app/routes/toolbelt.deck-check.tsx:106-113,168-180`), so `30C` cards are missing from legality counts.
- Deck Identity Radar parses pasted text before auditing (`apps/web/app/routes/toolbelt.deck-audit.tsx:46-53`), so `30C` cards are omitted from scoring.
- Article fenced decklists (`apps/web/app/routes/articles.$slug.tsx:54`, `apps/web/app/features/decklist/extractDecklistRefs.ts:27-37`) omit `30C` cards and their card refs.
- Lazy legacy version migration (`packages/logic/src/decklist/migration.ts:54`) loses `30C` lines while converting `decklistText` to structured data.

Separately, unrecognized lines are never reported. `DecklistParseError` exists in `packages/logic/src/decklist/types.ts:20-28` and is exported, but no code constructs or consumes it. The existing test `packages/logic/src/decklist/parser.test.ts:271-275` asserts that an invalid card line (`2 Boss's Orders PAL`) produces zero entries, codifying the silent-skip behavior that issue #511 and the selected discovery ask to replace.

## Goals and success signals

- Decklists containing digit-leading set codes such as `30C` parse, save, version, check, audit, and round-trip without silent card loss.
- Every non-empty line that the parser cannot place is reported as a `DecklistParseError`; Workshop save, Deck Legality Check, and Deck Identity Radar refuse invalid input with an inline error that names the offending line; `migrateDeckVersion` fails explicitly with the line. Article rendering stays partial and does not throw, and the Workshop importer keeps its existing generic unprocessable error for failed backup migration.
- Existing valid TCG Live decklists keep the same parsed sections, entries, and totals, with an empty `errors` array.
- The change stays inside `packages/logic` and existing web callers, adds no dependency, and keeps decklist-tools as the two-consumer boundary defined by the approved format-model spec.
- `pnpm test`, `pnpm typecheck`, and `pnpm lint` pass.

## Users and use cases

- **Workshop player:** pastes or edits a TCG Live decklist containing the newest set (`30C`); saving preserves those cards and versioning behaves as before. Pasting malformed or incomplete lines returns an inline error naming the line, and no deck or version is written.
- **Toolbelt visitor:** pastes a decklist into Deck Legality Check or Deck Identity Radar; `30C` cards are included in results. Malformed input returns an inline error naming the line instead of misleading partial results.
- **Article reader and content author:** fenced decklists on articles render all cards, and authored article decklists are test-guarded to parse cleanly.
- **Workshop importer:** imports a legacy backup whose versions use `decklistText`; clean legacy text preserves `30C` entries, while malformed text fails explicitly instead of dropping cards.

## Requirements

1. `parseDecklist` accepts a card line whose set-code token starts with an ASCII digit, including `4 Exeggcute 30C 1`.
2. A set-code token qualifies when it is at least two ASCII alphanumeric characters and contains at least one ASCII letter, case-insensitive. Colon characters and all-digit tokens do not qualify.
3. `ParsedDecklist` includes a required `errors: readonly DecklistParseError[]` field, which is empty for valid input.
4. Blank and whitespace-only lines, recognized section headers, valid `Total Cards: N` footer lines, and valid card lines inside a section produce no parse error.
5. Every other non-empty line produces exactly one `DecklistParseError` and is not added as an entry.
6. A valid card line before the first section header produces one parse error and does not create an implicit section.
7. Each `DecklistParseError` has `_tag: "DecklistParseError"`, a 1-based `line` number, `rawLine` equal to the original line text without its line terminator, a non-empty human-readable `message`, and the `errors` array is ordered by input line.
8. `parseDecklist` remains a synchronous pure function in `packages/logic` that never throws for string input and continues scanning after a bad line; `sections` and `computedTotal` include only accepted entries.
9. `toDecklist` continues to drop parser diagnostics when storing a structured decklist, and `serializeDecklist` followed by `parseDecklist` preserves `30C` entries with zero errors.
10. `migrateDeckVersion` fails with `DeckVersionMigrationError` naming the first offending line when legacy `decklistText` has parse errors, and preserves `30C` entries when the text is clean.
11. A new `InvalidDecklistError` tagged error is exported from `@pokedojo/logic` with `errors` and `message` fields, and `saveDeck` includes it in its error union and returns it when input has parse errors.
12. `saveDeck` writes no deck, deck version, or metadata when it returns `InvalidDecklistError`; when input is clean it preserves `30C` entries and existing version-creation and metadata-only semantics.
13. The Workshop deck route action maps `InvalidDecklistError` to an inline `ActionResult` failure with `reason: "invalid"`, HTTP status 400, `field: "decklistText"`, and an error message containing the first error's line number and raw line; the deck form displays the message on the decklist field.
14. Deck Legality Check returns an inline `{ error }` containing the first parse error's line number and raw line, with no `cards` or `summary`, and performs no card repository lookups when the pasted decklist has parse errors.
15. Deck Identity Radar returns an inline `{ error }` containing the first parse error's line number and raw line, with no `result`, and does not call `auditDeck` when the pasted decklist has parse errors.
16. Article fenced decklists and `extractDecklistRefs` use the updated parser and do not throw when parse errors exist; every fenced `decklist` block committed under `apps/web/app/content/articles` parses with an empty `errors` array.
17. `packages/logic/src/decklist/parser.ts` does not import `@dierkens.dev/ptcg-decklist-tools`; `formatCandidates` and `parseCustomFormatLabel` remain the only decklist-tools consumers, and card identity and legality resolution outside the parser are unchanged.
18. No new dependency is added to `packages/logic` or any app.

## Module interfaces and types

```ts
// packages/logic/src/decklist/types.ts
export interface ParsedDecklist {
  readonly computedTotal: number;
  readonly declaredTotal?: number;
  readonly errors: readonly DecklistParseError[];
  readonly sections: readonly DecklistSection[];
}

export interface DecklistParseError {
  readonly _tag: "DecklistParseError";
  readonly line: number;
  readonly message: string;
  readonly rawLine: string;
}

// packages/logic/src/decklist/parser.ts (signature unchanged)
export function parseDecklist(input: string): ParsedDecklist;

// packages/logic/src/decklist/errors.ts, re-exported from decklist/index.ts and @pokedojo/logic
export class InvalidDecklistError extends Data.TaggedError("InvalidDecklistError")<{
  readonly errors: readonly DecklistParseError[];
  readonly message: string;
}> {}

// apps/web/app/lib/workshop.server.ts
export type ActionField = "decklistText" | "format" | "rulesetId" | "rulesetLabel";

// apps/web/app/features/workshop/mutations.ts
saveDeck error union adds InvalidDecklistError
```

## Acceptance criteria

- [ ] `parseDecklist("Pokémon: 5\n4 Exeggcute 30C 1\n1 Ultra Ball SVI 196")` returns both entries, `computedTotal: 5`, and `errors: []`.
- [ ] Digit-leading and mixed digit/letter set codes parse; an all-digit set-code token produces one parse error; existing standard and expanded fixtures, CRLF input, extra whitespace, missing footer, unaccented Pokemon spelling, and promo collector numbers (`TG01`) produce `errors: []`.
- [ ] `2 Boss's Orders PAL` and `4 Exeggcute SVI 1` before a section header each produce one `DecklistParseError` with the correct 1-based line and `rawLine`, add no entry, and do not prevent later valid lines from parsing.
- [ ] Blank lines, recognized section headers, valid `Total Cards: N` footer lines, and valid card lines inside a section produce no errors; errors stay ordered by line.
- [ ] `serializeDecklist` and `parseDecklist` round-trip a decklist containing a `30C` entry with identical entries and zero errors.
- [ ] `migrateDeckVersion` preserves a `30C` entry from legacy `decklistText`; malformed legacy text fails with `DeckVersionMigrationError` naming the line.
- [ ] `saveDeck` returns `InvalidDecklistError` on malformed input without writing deck metadata, deck, or version; a clean `30C` decklist creates a version with the entry preserved.
- [ ] The Workshop deck action returns status 400 inline failure data with `field: "decklistText"` and the line message, and the deck form renders that error.
- [ ] Deck Legality Check and Deck Identity Radar actions return inline errors with line details and no result or card lookups for malformed input; valid `30C` input includes the `30C` card in results.
- [ ] All committed article fenced decklists parse with zero errors; article rendering and `extractDecklistRefs` do not throw on malformed decklist fences.
- [ ] `formatCandidates` keeps `TEF-30C` as the first candidate for the existing TEF Scyther fixture (`packages/logic/src/format-window/candidates.test.ts:17-24`), and returns a non-empty list starting with `30C-30C` for a decklist containing a `30C` card ref (current fittingWindows order is `30C-30C`, `PBL-30C`, `CRI-30C`, `POR-30C`, `ASC-30C`, `PFL-30C`, `MEP-30C`, `MEG-30C`, `MEE-30C`). `packages/logic/src/decklist/parser.ts` has no decklist-tools import.
- [ ] New parser, migration, Workshop mutation/action, Deck Check, Deck Audit, and article content tests pass, and `pnpm test`, `pnpm typecheck`, and `pnpm lint` pass.

## Non-goals

- Adding colon-containing gallery ref syntax or other decklist-tools paste formats; only digit-leading alphanumeric set codes are added to the local TCG Live export parser.
- Importing `@dierkens.dev/ptcg-decklist-tools` into `decklist/parser.ts`; that would amend the approved format-model spec and require H5 routing.
- Changing MDX `<Card ref>` or `<CardStrip refs>` parsing in `apps/web/app/features/decklist/extractDecklistRefs.ts`; `MARKDOWN_CARD_REF_RE` still rejects `30C-1` and is a separate follow-up.
- Changing card identity or legality resolution for `30C` (ADR 0009 parent-prefix behavior stays as is).
- Changing the separate ingestion transcript parser in `apps/ingest/src/transform/decision-trainer/decklist-parser.ts`.
- Supporting localized section headers, headerless implicit sections, or new section types beyond Pokémon, Trainer, and Energy.
- Backfilling or recovering lines already lost from stored `DeckVersion` snapshots.

## Decisions

- **Extend `ParsedDecklist` with an `errors` array rather than introducing a new result wrapper or throwing.** The parser stays synchronous and pure, callers can inspect diagnostics, and article rendering can use partial valid entries without exception control flow. All existing `ParsedDecklist` object literals must add `errors: []`, including the production synthetic decklist in `packages/logic/src/deck-audit/overlay.ts:59-68` and test fixtures in `deck-audit/*.test.ts`.
- **Treat every unrecognized non-empty line as an error, while blank lines, recognized headers, valid footers, and valid in-section card lines are allowed.** This replaces the current silent skip, including the current test expectation for `2 Boss's Orders PAL`.
- **Reject card lines before any section header.** TCG Live export format defines sections, and the local section type has no unknown section. No implicit section is created.
- **Use the set-code rule `[A-Za-z0-9]{2,}` with at least one ASCII letter, and keep collector-number grammar unchanged.** `30C` passes; all-digit tokens such as `151` do not become set codes; colon-containing codes remain unsupported at this layer. Case is preserved as parsed, matching existing behavior.
- **Strict callers reject the whole input when any error exists.** Workshop save, Deck Check, and Deck Audit do not persist or analyze partial decklists. `migrateDeckVersion` fails explicitly with `DeckVersionMigrationError`. The parser still returns partial entries for diagnostics and article rendering; the Workshop importer keeps its existing generic unprocessable error for failed backup migration.
- **Add `InvalidDecklistError` for Workshop mutation errors and extend `ActionField` with `decklistText`.** ADR 0008 (`docs/adr/0008-server-verified-identity-and-workspace-writes.md:43-48`) requires expected user-input failures to return inline action data while infra failures reach `ErrorBoundary`. `apps/web/app/lib/workshop.server.ts:14-16,78-97` owns the `ActionField` vocabulary, the `failure()` helper, and the `FAILURE_STATUS` mapping that turns `reason: "invalid"` into HTTP 400 and carries the field; `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx` maps the error accordingly.
- **Keep `parseDecklist` result fields and `computedTotal` semantics for existing callers, and update `parser.test.ts`, `serialize.test.ts`, `migration.test.ts`, `packages/logic/src/deck-audit/overlay.ts`, `deck-audit` test fixtures, `mutations.test.ts`, and web route tests.** Existing `ParsedDecklist` fixtures and the production synthetic decklist must include `errors: []`; new tests cover the new grammar and every affected caller.
- **Keep the MDX card-ref grammar (`MARKDOWN_CARD_REF_RE`) out of scope.** It parses authored article refs rather than TCG Live decklist text; record it as a follow-up instead of widening this spec.

## Open questions

None.

## Risks and rollback

- **Stricter rejection may refuse pasted text that previously appeared to work partially**, such as notes, deck titles, or malformed card lines mixed into a deck export. This is the requested fail-loud behavior; the error names the line so the user can fix it. Rollback is a code revert, which restores silent skipping and 30C loss.
- **Legacy `decklistText` documents with unrecognized lines may now fail migration instead of migrating partially.** Existing Firestore list paths drop malformed docs with a warning; single reads fail explicitly. No production scan was performed. Mitigation: validate against sampled legacy documents or emulator fixtures before deploy; if a document is unreadable, restore it from a backup or fix its text.
- **Callers must not ignore `errors`.** The required field makes diagnostics visible but does not force a check at compile time. Mitigation: route action and mutation tests assert no partial writes or results when errors are present.
- **Stored decks already truncated by the old parser cannot be recovered** because only structured snapshots were stored. Users must re-paste or re-export the affected deck; the new save preserves `30C` lines going forward.
- **Rolling back after 30C save creates a data caveat:** stored structured versions keep `30C` entries, but the old parser will drop them again on the next round-trip comparison or save. Export any affected decks before rolling back.
