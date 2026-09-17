# Spec: TCGdex id as the card/set key

**ADR:** `docs/adr/0009-tcgdex-id-as-card-key.md`
**Trigger:** `30th` and `30th-c` share live code `30C`; the normalizer silently overwrites `sets/30C` and `cards/30C-001…030`.

## Goals

1. `cards`/`sets` doc ids are unique by construction and independent of TCG Live codes.
2. Live decklist refs still resolve to exactly one card, or fail loudly.
3. One-shot migration with zero LLM re-classification.

## Non-goals

- Making Classic Collection cards reachable from a Live ref (blocked on TCGdex data).
- Changing `CardReference` (`{setCode, collectorNumber}`) — decks keep storing Live refs.
- Changing the image bucket layout (already `{tcgdexId}/{pad3}.jpg`).

## Identity (packages/logic/src/card-identity)

```ts
/** `{tcgdexSetId}-{localId}`, localId verbatim (no padding; TCGdex ids are already padded). */
export function cardDocId(tcgdexSetId: string, localId: string): string;

/** Split on the LAST `-`: set ids may contain `-` and `.` (e.g. `30th-c`, `me02.5`). */
export function splitCardDocId(docId: string): null | { readonly localId: string; readonly tcgdexSetId: string };
```

- `refKeyFromDocId` is **deleted**. Callers that need `${setCode}-${collectorNumber}` build it from the card doc's `liveCode` + `localId` fields.
- `padLocalId` stays for Live-ref → localId conversion (Live `76` → TCGdex `076` via the set's `paddingWidth`).
- `coverage.ts` `selfHostedSetIdsFromCoverage` splits image keys on the **last** `-`.

## Firestore documents

`sets/{tcgdexId}` — unchanged fields; `liveCode` is now data, not key.
`cards/{tcgdexId}-{localId}` — unchanged fields; `setId` (tcgdex) and `localId` already present.

## Set catalog (packages/logic/src/set-catalog)

Render-side only (image URL resolution). `SET_BY_LIVE_CODE` includes only sets with `cardCount > 0` and `buildSetCatalog` fails on duplicates as a second line of defence:

```ts
export class DuplicateLiveCodeError extends Data.TaggedError("DuplicateLiveCodeError")<{
  readonly liveCode: string;
  readonly tcgdexIds: readonly string[];
}> {}

/** Fails when two sets with cardCount > 0 share a liveCode. */
export function buildSetCatalog(
  sets: readonly SetCatalogSource[],
  selfHostedSetIds: ReadonlySet<string>,
): Effect.Effect<readonly SetCatalogEntry[], DuplicateLiveCodeError>;
```

`pnpm ops set-catalog` surfaces `DuplicateLiveCodeError` and exits non-zero. A `catalog.test.ts` case asserts the invariant over the committed catalog.

## Live-ref resolution (packages/db)

`getCard(ref)` / `getByRefs(refs)` / search-by-ref resolve against **live Firestore** so new sets work without a deploy:

1. `sets.where("liveCode", "==", ref.setCode).where("cardCount", ">", 0)` (composite index: `liveCode ASC, cardCount ASC`). Results are memoised per request in `getByRefs`.
2. 0 docs → `CardNotFoundError` (existing type).
3. >1 docs → `AmbiguousLiveCodeError` — upstream data error, never guessed:

```ts
export class AmbiguousLiveCodeError extends Data.TaggedError("AmbiguousLiveCodeError")<{
  readonly liveCode: string;
  readonly tcgdexIds: readonly string[];
}> {}
```

4. `docId = cardDocId(set.tcgdexId, padLocalId(ref.collectorNumber, set.paddingWidth))`; point read as today.

`CardRepository`/`CardSearch` error unions gain `AmbiguousLiveCodeError`; web loaders map it to a 502-style inline `Callout` ("set data conflict"), not a blank page.

## Normalizer uniqueness guard (apps/ingest/src/transform/card-normalizer)

Primary line of defence. After normalising set rows, if two sets with `cardCount > 0` share a `liveCode`, the pass fails with `DuplicateLiveCodeError` (imported from `@pokedojo/logic`). Sets with `cardCount === 0` are still written — they are browsable by TCGdex id, just not Live-addressable.

## Normalizer (apps/ingest/src/transform/card-normalizer)

- `normalizeSet`: `docId = tcgdexId`.
- `normalizeCard`: `docId = cardDocId(setId, localId)`; `paddingWidthByLiveCode` lookup is dropped (no padding needed for the key). Card rows still fail `IncompleteMetadataError` when `setId`/`localId`/`liveCode`/`name`/`setName` are missing.
- Key uniqueness is by construction; live-code uniqueness is the guard above.

## Migration (apps/ingest/src/scripts/migrate-card-ids-to-tcgdex.ts)

Pattern: `dedupe-card-docids.ts` (paged, `--dry-run`, idempotent, batch ≤ 450).

```ts
export class MigrationMappingError extends Data.TaggedError("MigrationMappingError")<{
  readonly collection: string;
  readonly oldId: string;
  readonly reason: "missing-liveCode" | "missing-localId" | "unknown-set";
}> {}
```

Steps, in order:
1. **Derive map** `oldId → newId` from `cards` docs: `newId = cardDocId(doc.setId, doc.localId)`. Any doc lacking `setId`/`localId` → `MigrationMappingError` (abort in dry-run; skip + report in live run).
2. **Rewrite `sets`**: `sets/{liveCode}` → `sets/{tcgdexId}`.
3. **Rewrite `cards`**: copy to new id, delete old.
4. **Rewrite `card_functions`** (6.7k) and **`card_roles`**: new doc id + `cardId` field via the map. Unmapped ids reported, not dropped.
5. **Rewrite embeddings blob**: re-key vectors via the map; unmapped keys dropped with a count in the report.
6. Report: per-collection `{ rewritten, skipped, unmapped }`.

Rollout: dry-run → live run → deploy PR (readers + normalizer + catalog) → re-run `pnpm ops set-catalog` → trigger `card-normalizer` → verify `cards/30th-001` and `cards/30th-c-001` both exist.

## Touch list

| Area | Files |
|---|---|
| identity | `card-identity/doc-id.ts`, `card-image/resolve.ts`, `set-catalog/coverage.ts`, `set-catalog/build.ts`, `set-catalog/lookup.ts`, tests |
| db reads | `queries/card-repository-firestore.ts`, `queries/card-search-firestore.ts` (local `cardDocId` helpers removed) |
| web | `routes/articles.$slug.tsx` (`refKeyFromDocId` → field-based key) |
| ingest | `transform/card-normalizer/pass-normalize.ts` + tests, new migration script |
| infra | `infra/ingest.ts` — Pulumi `gcp.firestore.Index` on `sets(liveCode ASC, cardCount ASC)` (see ADR-0004 pattern near line 284) |
| scripts | `commands/audit-kata.ts`, `classify-cards.ts`, `commands/set-catalog.ts` |
| docs | `CONTEXT.md` (done), `agent-patterns/reading-data.md` naming section |

## Acceptance

- Unit: `cardDocId("30th-c","001") === "30th-c-001"`; `splitCardDocId("30th-c-001")` round-trips; `buildSetCatalog` fails on duplicate playable live codes and excludes `cardCount === 0` from the live index.
- Integration: `card-normalizer` on the current BQ window writes both 30th sets with no overwrite.
- Read path: a pasted Live line `1 Pikachu ex 30C 54` resolves to `cards/30th-054`; `30th-c` (`cardCount 0`) is invisible to the live-code query.
- Migration dry-run reports 0 unmapped `card_functions` ids before the live run.
