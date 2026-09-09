# Deck Data Model — Structured Source of Truth

## Summary

Make a deck's card list a first-class, validated structure (`Decklist`) stored on
`DeckVersion`, instead of a raw TCG Live text blob (`decklistText`). The text
becomes fully derivable via a new pure `serializeDecklist`; existing text-only
versions migrate lazily on read. This is the foundation the future DeckList
renderer and inline deck editor build on, and it lets any surface decorate the
deck with card media (images, rarity, legality) resolved from its `CardReference`s.

## Motivation

Today `DeckVersion.decklistText` is a `string` (the raw TCG Live export). Every
surface that needs structure re-parses it (`parseDecklist` in deck-check and
deck-audit) and re-fetches card faces, and there is no shared structured "deck"
type. The goal is to store the real data structure so the deck is a reusable
object that can be decorated with media at different parts of the website, and
so an inline card editor (add/search/modify, not raw text editing) becomes
possible. This spec delivers the data-model foundation only; the renderer and
editor are separate follow-up specs.

## Scope

**In scope (this spec):**

- `packages/types`: `Decklist` schemas (`CardReferenceSchema`,
  `DecklistEntrySchema`, `DecklistSectionSchema`, `DecklistSchema`) + derived
  types.
- `DeckVersionSchema`: replace `decklistText: S.String` with
  `decklist: DecklistSchema`.
- `packages/logic`: `serializeDecklist` (structure → TCG Live text) and
  `migrateDeckVersion` (lazy migration for legacy text-only versions); export
  the `decklist` module from the logic root.
- `apps/web`: workshop saves/reads `decklist`; the paste box is fed from
  `serializeDecklist`; the workspace store decode path applies `migrateDeckVersion`.

**Out of scope (deferred to later specs):**

- DeckList renderer + bulk card fetch (consumes the structure; uses
  `CardSearch.getByRefs` + a bulk resource route).
- Inline deck editor (search/add/remove/increment cards) in the workshop.
- Deck-rules validation (60 cards, ≤4 copies except basic Energy, legality) —
  decisions deferred; nothing here blocks adding validation later, and legal
  denormalization can be added when the use case arises.
- Canonicalization of `name` at write time — store as parsed/picked, canonical
  name resolved from the card at render time.
- Media snapshot storage — media is resolved at read/render time from `ref`s.

## 1. Data Model

New Effect Schemas in `packages/types/src/decklist.ts`:

```ts
const CardReferenceSchema = S.Struct({
  setCode: S.String,
  collectorNumber: S.Number,
});

const DecklistEntrySchema = S.Struct({
  count: S.Number,
  name: S.String,
  ref: CardReferenceSchema,
});

const DecklistSectionSchema = S.Struct({
  type: S.Literal("Pokémon", "Trainer", "Energy"),
  entries: S.Array(DecklistEntrySchema),
});

const DecklistSchema = S.Struct({
  sections: S.Array(DecklistSectionSchema),
});

// derived types: CardReference, DecklistEntry, DecklistSection, Decklist
```

- The stored shape is minimal: `Decklist = { sections: [{ type, entries }] }`.
  The parser's diagnostic fields (`declaredCount` per section, `computedTotal`,
  `declaredTotal`) are derivable and NOT stored.
- `CardReference` stays the lossless identity. The schema version in `types` is
  structurally identical to the existing logic interface
  (`packages/logic/src/card-registry/types.ts`), so no import cycle (types is a
  leaf) and no name clash (the schema type is used structurally).
- `name` is captured at write time (as parsed from paste, or as picked from card
  search later). It is the display fallback before a face resolves; media
  decoration resolves from `ref`. Keeping `name` makes `serializeDecklist`
  work without a fetch.

`DeckVersionSchema` (`packages/types/src/deck-version.ts`) changes:

```ts
const DeckVersionSchema = S.Struct({
  changeNote: S.NullOr(S.String),
  createdAt: S.Number,
  deckId: S.String,
  decklist: DecklistSchema, // NEW — authoritative
  id: S.String,
});
```

`decklistText` is removed entirely; it is derived on demand.

## 2. Import / Export / Serialization

- **Import** stays `parseDecklist` (`packages/logic/src/decklist/parser.ts`,
  unchanged). Paste TCG Live text → `Decklist` → store.
- **Export** / paste-box display uses new pure `serializeDecklist(decklist)`
  (`packages/logic/src/decklist/serialize.ts`): emits a valid TCG Live export —
  section headers with computed counts (`Pokémon: 19`, `Trainer: 33`,
  `Energy: 8`) in canonical order, one `count name SET NUM` line per entry, and
  a `Total Cards: N` footer.
- **Round-trip:** `serialize(parse(text))` is semantically identical — card
  names (incl. `Poké`) and counts preserved; only whitespace and the
  `Pokémon`/`Pokemon` spelling may normalize. Collector numbers are emitted
  unpadded (the parser reads them back fine).

## 3. Migration & Backward Compatibility

Existing `DeckVersion` documents store only `decklistText`. Because versions are
immutable append-only snapshots, use a **lazy read migration** (no destructive
backfill):

`migrateDeckVersion(raw)` (`packages/logic/src/decklist/migration.ts`) is a pure
Effect returning `DeckVersion`, erroring explicitly:

- Has valid `decklist` → decode and pass through.
- Has `decklistText` only → `parseDecklist` it, inject `decklist`, decode.
- Has neither → fail with `DeckVersionMigrationError` (no blanket `try/catch`).

It is applied at the workspace-store decode boundary
(`apps/web/app/lib/firebase-workspace-store.ts`), replacing the raw
`decodeDeckVersion` for the version reads (`getDeckVersion`, `listVersionsForDeck`).

## 4. Workshop Wiring

`apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`:

- **Save:** `saveDeckVersion` writes `decklist: toDecklist(parseDecklist(decklistText))`.
- **Load/display:** `currentVersion.decklist` is the source; the paste box value
  is `serializeDecklist(currentVersion.decklist)`.

The existing raw-text textarea stays in this spec (the inline editor is #3); it
is now fed from the derived text and writes through the parse→structure path.

## 5. Validation & Error Handling (Effect Patterns)

- All Firestore-boundary decode via `@effect/schema`
  (`Schema.decodeUnknown(..., { onExcessProperty: "ignore" })`) — no Zod, no
  type assertions.
- `parseDecklist` and `serializeDecklist` are pure and total (no side effects,
  no throws).
- `migrateDeckVersion` returns an explicit `DeckVersionMigrationError`; the
  store maps failures to the existing `WorkspaceStoreError`.
- No blanket `try/catch`; `Effect.gen` + explicit error mapping.

## 6. Module Exports

- `packages/logic/src/decklist/types.ts`: UNCHANGED — parse types keep their
  diagnostics (`declaredCount` per section, `computedTotal`, `declaredTotal`)
  used by `parseDecklist`, deck-check, and deck-audit. The stored structure is
  schema-owned in `packages/types`; `toDecklist` (in `serialize.ts`) maps a
  `ParsedDecklist` to the stored `Decklist`, dropping diagnostics.
- Add `packages/logic/src/decklist/serialize.ts` (`serializeDecklist`,
  `toDecklist`), `migration.ts` (`migrateDeckVersion`), `index.ts`, and export
  `./decklist` from `packages/logic/src/index.ts`.

## 7. Testing

- `packages/types`: `DecklistSchema` decode — valid doc, rejects malformed
  shape, ignores excess fields.
- `packages/logic`: `serializeDecklist` — format matches TCG Live, accent names
  (`Poké`), energy lines, round-trip `serialize(parse(text))` stability;
  `migrateDeckVersion` — modern passthrough, legacy text-only → structure,
  missing-both → error.
- `apps/web`: workspace store version decode with a legacy text-only fixture
  (via the existing in-memory store / decode tests).

## 8. Files Touched (shape)

- `packages/types/src/decklist.ts` (new), `deck-version.ts`, `index.ts`.
- `packages/logic/src/decklist/serialize.ts` (new) + `types.ts` (unchanged):
  `serializeDecklist` + `toDecklist`; parse types stay local. Plus `migration.ts`
  (new), `index.ts` (new); `packages/logic/src/index.ts`.
- `apps/web/app/lib/firebase-workspace-store.ts`.
- `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx`.
- Co-located tests.

## Open Questions (accepted)

- Exact placement of the `Decklist` schema exports and the `CardReference`
  schema naming in `packages/types` — resolved at planning time per existing
  conventions; the schema `CardReference` type is structural, not re-exported
  under a name that collides with `packages/logic`'s interface.
- Whether `migrateDeckVersion` lives as a pure Effect in logic vs a schema
  transform — decided: pure Effect in logic (types cannot import logic).
