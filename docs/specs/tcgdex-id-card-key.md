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

Render-side only (image URL resolution). `live-addressable.ts` holds the pure parent-prefix rule shared by every guard:

```ts
/** Among sets sharing one live code, the unique set whose tcgdexId prefixes all others. */
export function resolveLiveAddressableSet<T extends { tcgdexId: string }>(candidates: readonly T[]):
  | { _tag: "none" } | { _tag: "resolved"; set: T } | { _tag: "ambiguous"; tcgdexIds: readonly string[] };

/** Index every set by live code, or report the first code with no unique parent. */
export function liveAddressableSets<T extends LiveCodedSet>(sets: readonly T[]):
  | { _tag: "resolved"; byLiveCode: ReadonlyMap<string, T> }
  | { _tag: "ambiguous"; liveCode: string; tcgdexIds: readonly string[] };
```

`SET_BY_LIVE_CODE` is `liveAddressableSets(SET_CATALOG).byLiveCode` (companions resolve to their parent; zero-card promo sets stay addressable) and `buildSetCatalog` fails on ambiguity as a second line of defence:

```ts
export class DuplicateLiveCodeError extends Data.TaggedError("DuplicateLiveCodeError")<{
  readonly liveCode: string;
  readonly tcgdexIds: readonly string[];
}> {}

/** Fails when sets sharing a liveCode have no unique parent-prefix set. */
export function buildSetCatalog(
  sets: readonly SetCatalogSource[],
  selfHostedSetIds: ReadonlySet<string>,
): Effect.Effect<readonly SetCatalogEntry[], DuplicateLiveCodeError>;
```

`pnpm ops set-catalog` surfaces `DuplicateLiveCodeError` and exits non-zero. A `catalog.test.ts` case asserts the invariant over the committed catalog.

## Live-ref resolution (packages/db)

`getCard(ref)` / `getByRefs(refs)` / search-by-ref resolve against **live Firestore** so new sets work without a deploy:

1. `sets.where("liveCode", "==", ref.setCode)` (single-field index, no composite needed), then `resolveSetDocForLiveCode(docs)` (`packages/db/src/queries/live-code.ts`) applies the parent-prefix rule. Results are memoised per request in `getByRefs`.
2. `none` → `CardNotFoundError` (existing type).
3. `ambiguous` → `AmbiguousLiveCodeError` — upstream data error, never guessed:

```ts
export class AmbiguousLiveCodeError extends Data.TaggedError("AmbiguousLiveCodeError")<{
  readonly liveCode: string;
  readonly tcgdexIds: readonly string[];
}> {}
```

4. `docId = cardDocId(set.tcgdexId, padLocalId(ref.collectorNumber, set.paddingWidth))`; point read as today.

`CardRepository`/`CardSearch` error unions gain `AmbiguousLiveCodeError`; web loaders map it to a 502-style inline `Callout` ("set data conflict"), not a blank page.

## Normalizer uniqueness guard (apps/ingest/src/transform/card-normalizer)

Primary line of defence. After normalising set rows, `liveAddressableSets(setDocs)` must resolve; otherwise the pass fails with `DuplicateLiveCodeError` (imported from `@pokedojo/logic`). Companion sets are still written — they are browsable by TCGdex id, just not Live-addressable by the shared code. The web card route accepts both forms: `/cards/{LIVE}/{n}` resolves via `getByRef`, and when that misses, `/cards/{tcgdexSetId}/{localId}` resolves via `getByDocId`. `cardHref()` in `@pokedojo/logic` picks the Live form only when the committed catalog says that Live code addresses the card's set; otherwise it emits the doc-id form (so `30th-c` prints never link to the `30th` card).

## Normalizer (apps/ingest/src/transform/card-normalizer)

- `normalizeSet`: `docId = tcgdexId`.
- `normalizeCard`: `docId = cardDocId(setId, localId)`; `paddingWidthByLiveCode` lookup is dropped (no padding needed for the key). Card rows still fail `IncompleteMetadataError` when `setId`/`localId`/`liveCode`/`name`/`setName` are missing.
- Key uniqueness is by construction; live-code uniqueness is the guard above.

## Migration (apps/ingest/src/scripts/migrate-card-ids-to-tcgdex.ts)

Paged, `--dry-run`, idempotent, batch ≤ 450 (the old `dedupe-card-docids.ts`, which assumed live-code keys, is removed). Two phases so readers never see a half-migrated store:

- **copy** (default): upsert new-keyed `sets`/`cards`/`card_functions`/`card_roles` docs and the embeddings blob. Old docs stay; both old and new readers work. Safe to re-run.
- **`--delete-old`**: after readers are deployed and verified, delete old-keyed docs whose new-keyed twin exists. The map is derived from the still-present old `cards` docs, so a partial run is retryable.

```ts
export class MigrationMappingError extends Data.TaggedError("MigrationMappingError")<{
  readonly collection: string;
  readonly oldId: string;
  readonly reason: "missing-localId" | "missing-setId" | "unknown-set";
}> {}
```

Each run, in order:
1. **Derive map** `oldId → newId` from every `cards` doc (old- and new-keyed): `newId = cardDocId(doc.setId, doc.localId)`. Docs lacking `setId`/`localId` → `MigrationMappingError`; dry-run logs all of them then fails, live runs skip + count them.
2. **`card_functions`** (6.7k) and **`card_roles`**: keyed by old card id via the map; `card_functions` also gets `cardId` re-stamped.
3. **`cards`**.
4. **Embeddings blob** (copy phase only): re-key vectors via the map; unmapped keys dropped with a count. Safe mid-window because both doc generations exist and readers join by `getByDocId`.
5. **`sets`**: `sets/{liveCode}` → `sets/{tcgdexId}` from the doc's `tcgdexId` field.
6. Report: per-collection `{ rewritten, skipped, unmapped, missing-target }`.

Per doc: `copy` creates the new-keyed doc only if it does not already exist (a fresher normalizer write is never overwritten); `--delete-old` deletes the old doc only if the new twin exists. Both phases use one paged scan per collection and batches ≤ 450.

Mid-window a set exists under both keys with the same `tcgdexId`; `resolveSetDocForLiveCode` collapses those to one candidate, preferring the tcgdexId-keyed doc.

Rollout: copy dry-run → copy → deploy PR (readers + normalizer + catalog) → `pnpm ops set-catalog` → trigger `card-normalizer` → verify `cards/30th-001` and `cards/30th-c-001` → `--delete-old --dry-run` → `--delete-old`.

## Touch list

| Area | Files |
|---|---|
| identity | `card-identity/doc-id.ts`, `card-image/resolve.ts`, `set-catalog/coverage.ts`, `set-catalog/build.ts`, `set-catalog/lookup.ts`, tests |
| db reads | `queries/card-repository-firestore.ts`, `queries/card-search-firestore.ts` (local `cardDocId` helpers removed) |
| web | `routes/articles.$slug.tsx` (`refKeyFromDocId` → field-based key) |
| ingest | `transform/card-normalizer/pass-normalize.ts` + tests, new migration script |
| scripts | `commands/audit-kata.ts`, `classify-cards.ts`, `commands/set-catalog.ts` |
| docs | `CONTEXT.md` (done), `agent-patterns/reading-data.md` naming section |

## Acceptance

- Unit: `cardDocId("30th-c","001") === "30th-c-001"`; `splitCardDocId("30th-c-001")` round-trips; `buildSetCatalog` fails when sets sharing a live code have no unique parent; `SET_BY_LIVE_CODE.get("30C")` is `30th` and `SET_BY_LIVE_CODE.get("MEP")` is `mep`.
- Integration: `card-normalizer` on the current BQ window writes both 30th sets with no overwrite.
- Read path: a pasted Live line `1 Pikachu ex 30C 54` resolves to `cards/30th-054`; `30th-c` defers to its parent `30th` under the live-code query.
- Migration dry-run reports 0 unmapped `card_functions` ids before the live run.
