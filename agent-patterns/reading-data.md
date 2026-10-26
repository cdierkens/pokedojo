# Reading Data — The Read Path

> **READ THIS FIRST** when your code needs to READ card, set, tournament, scenario, glossary, archetype, kata, or newsletter data — from a CLI command, a web loader, a transformer downstream in the pipeline, or an agent tool.
>
> For raw ingest and one-off analytical exploration, see `docs/agents/data-sources.md`.

## The Golden Rule

**Application code reads from Firestore, via typed Effect services. Never from BigQuery.**

```
                    WRITE SIDE                                READ SIDE
                    (ingest)                                  (apps + CLI)
External APIs ──→ Source ──→ BigQuery (raw_items) ──→ Transformer ──→ Firestore ──→ Effect services
                              │ canonical raw store                     │ normalized       │ typed interface
                              │                                         │ read model       │
                              └─ ad-hoc analytical queries only         └─ apps read here  └─ apps consume here
```

- **BigQuery** = raw ingest landing zone. Written by sources in `apps/ingest/src/sources/`.
- **Firestore** = normalized read model. Populated by transformers in `apps/ingest/src/transform/`.
- **Effect services** in `@pokedojo/logic` (interfaces) and `@pokedojo/db` (Firestore-backed impls) = the abstraction every consumer uses.

If you find yourself writing `new BigQuery()` or `bq.query(...)` outside `apps/ingest/**`, **STOP**. There's almost certainly a repository for what you need — check the inventory below. If there isn't, the correct fix is to add a transformer + repo, not to ad-hoc query BQ from the app layer.

## When BigQuery access outside `apps/ingest` IS allowed

Only two legitimate cases:

1. **One-off analytical scripts in `scripts/`** where no Firestore projection exists and the query is a genuine exploratory analysis, not a repeated app read. Example: `scripts/lib/meta-bq.ts` — there's no meta read model in Firestore yet, and `pnpm ops meta` is an operator tool, not an app path.
2. **Building a new transformer** in `apps/ingest/src/transform/`. Transformers read from BQ (their input) and write to Firestore (their output). This is the plumbing.

Anything else — CLI commands the team uses regularly, web loaders, agent tools, generation pipelines — must go through a repo. If the repo doesn't exist, build the projection.

## Service Inventory

All Effect service tags are defined in either `@pokedojo/logic` (domain concepts) or `@pokedojo/db` (Firestore-oriented queries). All Live implementations are in `@pokedojo/db`.

| Service | Tag | Reads | Interface | Live impl |
|---|---|---|---|---|
| `CardRepository` | `@pokedojo/logic/CardRepository` | `cards`, `sets` | `packages/logic/src/card-registry/repository.ts` | `packages/db/src/queries/card-repository-firestore.ts` |
| `CardSearch` | `@pokedojo/CardSearch` | `cards` (`searchTokens` index) | `packages/db/src/queries/card-search.ts` | `packages/db/src/queries/card-search-firestore.ts` |
| `EmbeddingStore` | `@pokedojo/EmbeddingStore` | GCS `card-embeddings/{ruleset}.json` (write side) | `packages/db/src/embeddings/embedding-store.ts` | same file (`EmbeddingStoreLive`) |
| `ArchetypeProfileQueries` | `@pokedojo/ArchetypeProfileQueries` | `archetype_profiles` | `packages/db/src/queries/archetype-profiles.ts` | `packages/db/src/queries/archetype-profiles-firestore.ts` |
| `FormatWindowQueries` | `@pokedojo/FormatWindowQueries` | `format_windows` | `packages/db/src/queries/format-windows.ts` | `packages/db/src/queries/format-windows-firestore.ts` |
| `GlossaryQueries` | `@pokedojo/GlossaryQueries` | `glossary` | `packages/db/src/queries/glossary.ts` | `packages/db/src/queries/glossary-firestore.ts` |
| `DojoQueries` | `@pokedojo/DojoQueries` | `belts`, `katas` | `packages/db/src/queries/dojo.ts` | `packages/db/src/queries/dojo-firestore.ts` |
| `ScenarioQueries` | `@pokedojo/ScenarioQueries` | `scenarios` | `packages/db/src/queries/scenarios.ts` | `packages/db/src/queries/scenarios-firestore.ts` |
| `NewsletterQueries` | `@pokedojo/NewsletterQueries` | `newsletter_editions` | `packages/db/src/queries/newsletter.ts` | `packages/db/src/queries/newsletter-firestore.ts` |
| `CardFunctionQueries` | `@pokedojo/CardFunctionQueries` | `card_functions` | `packages/db/src/queries/card-functions.ts` | `packages/db/src/queries/card-functions-firestore.ts` |
| `CardFunctionClassifier` | `@pokedojo/CardFunctionClassifier` | `card_functions` (read/write) | `packages/db/src/queries/card-function-classifier.ts` | `packages/db/src/queries/card-function-classifier-firestore.ts` |
| `CardFunctionSearch` | `@pokedojo/CardFunctionSearch` | `cards` + `card_functions` + embeddings + `archetype_profiles` | `packages/db/src/queries/card-function-search.ts` | `packages/db/src/queries/card-function-search-live.ts` |
| `CardFunctionQueryParser` | `@pokedojo/CardFunctionQueryParser` | (LLM) | `packages/db/src/queries/card-function-parser.ts` | `packages/db/src/queries/card-function-parser-live.ts` |
| `EmbeddingIndex` | `@pokedojo/EmbeddingIndex` | GCS blob | `packages/db/src/embeddings/embedding-index.ts` | (same file) |

Each `*Live` export composes the Firestore client automatically. Import it and provide it to your Effect program.

## Firestore document decoding

`packages/db/src/decode.ts` is the **only** place a raw Firestore document becomes
a typed value. Every `*-firestore.ts` reader decodes through one of its three
helpers instead of hand-rolling `Schema.decodeUnknownSync`/`decodeUnknownEither`:

| Helper | Failure behavior | Use for |
|---|---|---|
| `decodeFirestoreDoc(schema)` | Logs a warning, resolves to `null` | Nullable single-doc reads (e.g. progress docs) |
| `decodeFirestoreDocs(schema)` | Logs a warning per bad doc, drops it, keeps the rest | List reads |
| `decodeFirestoreDocOrFail(schema)` | Fails the Effect with a typed `FirestoreDecodeError` | Single required reads where the caller must distinguish "malformed" from "not found" |

A raw `decodeUnknownSync`/`decodeUnknownEither` call anywhere in `packages/db/src`
(outside `*.test.ts`) fails lint (`no-restricted-syntax` in `packages/db/eslint.config.js`) —
synchronous decode turns a malformed document into an unrecoverable defect
instead of a typed failure in the Effect error channel.

`*.test.ts` files are exempt: a handful of tests (`schemas.test.ts`,
`queries/newsletter.test.ts`, `seed/card-functions-manual.test.ts`) decode a
schema directly to assert its *shape* (required fields, excess-property
handling) — that's a schema-definition unit test, not a Firestore-document
read, so the policy doesn't apply.

## Usage Pattern

```ts
import { CardSearch, CardSearchLive } from "@pokedojo/db";
import { Effect } from "effect";

const program = Effect.gen(function* () {
  const search = yield* CardSearch;
  return yield* search.searchByTokens(["munkidori"], { limit: 10 });
});

const results = await Effect.runPromise(program.pipe(Effect.provide(CardSearchLive)));
```

For tests, inject a fake:

```ts
import { CardSearch } from "@pokedojo/db";
import { Layer } from "effect";

const CardSearchTest = Layer.succeed(CardSearch, {
  searchByToken: () => Effect.succeed([]),
  searchByTokens: () => Effect.succeed([fakeCard]),
});
```

No Firestore emulator required. This is the point of the abstraction.

## Common tasks — where to look

| I need to... | Use |
|---|---|
| Look up a card by Live ref (`SSP 76`) | `CardRepository.getCard(ref)`; repositories query `sets` by playable `liveCode` and then read `cards/{tcgdexSetId}-{localId}` |
| Fuzzy-search cards by name | `CardSearch.searchByTokens(["munkidori"])` |
| Get all sets | `CardRepository.getAllSets()` |
| Set metadata without I/O (liveCode↔tcgdexId, era, paddingWidth, selfHosted) | `SET_CATALOG` / `SET_BY_LIVE_CODE` / `SET_BY_TCGDEX_ID` from `@pokedojo/logic` — a committed module regenerated by `pnpm ops set-catalog` (reads `SetCatalogQueries`); CI fails on drift |
| Check card legality / regulation mark | `CardRepository.getCard(ref)` → `.regulationMark` |
| Derive deck-audit axis roles for cards | `CardFunctionQueries.getForCards` → `deriveRoleMap` (`@pokedojo/logic`) |
| Check whether a card is legal in a ruleset | `isLegalPrinting(card, ruleset)` / `legalNamesFor` (`@pokedojo/logic`) — never compare `regulationMark` inline |
| Read archetype signature cards | `ArchetypeProfileQueries` |
| Read the current Standard set window | `FormatWindowQueries.getCurrent("standard")` → `Option<FormatWindowDoc>` |
| Look up a glossary term | `GlossaryQueries` |
| Read a kata | `DojoQueries` |
| Read a scenario | `ScenarioQueries` |
| Query meta prevalence / weighted archetypes | **No repo yet.** Ad-hoc BQ via `scripts/lib/meta-bq.ts` is currently the answer. If you need this in the web app, build a `MetaSnapshotQueries` repo + a transformer that projects weighted meta into Firestore. |
| Search cards by function ("what heals a big ex") | `CardFunctionSearch.search({ ruleset, text, facets?, facetsMaterialized? })` — `ruleset` is required (pass a `Ruleset`, never a regulation mark); returns `{ results, parsedFacets, totalMatching }` |
| Hard-filter the card pool (type, stage, HP range, function verb…) | `FacetSpec` on the same call. Values OR within a facet, AND across; `matchesFacets`/`unionFacets` in `@pokedojo/logic` are the pure primitives. Facet queries filter the whole cached legal pool, so a narrow filter never under-fills `limit` |
| Re-run a search whose facets are already in URL state | pass `facetsMaterialized: true` — skips the Gemini parse; `parsedFacets` comes back `{}` |
| Look up a card's function classification | `CardFunctionQueries.getForCard` |
| Read every classification at once (cache it) | `CardFunctionQueries.listAll` |
| Review low-confidence classifications | `CardFunctionQueries.listLowConfidence` |

## When the data you need isn't in Firestore

Two situations:

1. **The projection exists but is stale/incomplete.** Check `apps/ingest/src/transform/` for the transformer that populates that collection. Trigger it via `pnpm ops trigger` or investigate the last failed run via `pnpm ops status`.

2. **No projection exists.** You need to add one. Steps:
   1. Define the domain interface in `packages/logic/src/<domain>/repository.ts`
   2. Add a Firestore-backed impl in `packages/db/src/queries/<domain>-firestore.ts`
   3. Export both from `@pokedojo/db` (add to `packages/db/src/index.ts`)
   4. Add a transformer in `apps/ingest/src/transform/<domain>-normalizer/` that reads from BQ and writes to Firestore
   5. Register the transformer in the pipeline
   6. See `agent-patterns/adding-ingest-source.md` for the shape of a source (transformers are similar)

Do NOT bypass this and query BQ from an app path. It creates duplicate SQL, drifts between read paths, and has no test seams.

## Anti-patterns (recent failures)

Real examples of what NOT to do, with the fix:

**❌ Reaching for `@google-cloud/bigquery` from a CLI command:**
```ts
// scripts/lib/cards-bq.ts (WRONG)
import { BigQuery } from "@google-cloud/bigquery";
const bq = new BigQuery();
const [rows] = await bq.query({ query: "SELECT ... FROM raw_items WHERE source='tcgdex' ..." });
```

**✅ Use the existing repo:**
```ts
import { CardSearch, CardSearchLive } from "@pokedojo/db";
// then Effect.provide(CardSearchLive) at the CLI entry point
```

**❌ Re-implementing JSON row decoders (`asString`, `asNumber`) in every script.** The domain repositories already return typed values.

**❌ Making a script "just call Firestore directly" instead of adding it to `@pokedojo/db`.** Every consumer should be behind a service so tests can inject a fake and future backend swaps (e.g., a search service upgrade to Typesense) don't require touching every call site.

## User Workspaces (server-written, per verified uid)

`workspaces/{uid}/…` (Workshop Decks, DeckVersions, Games) is the one
collection subtree NOT written by the ingest pipeline: the **web server**
writes it from route `action`s, per
`docs/adr/0008-server-verified-identity-and-workspace-writes.md`. Provide
`WorkspaceStoreLive(uid)` from `@pokedojo/db` per request with the uid
verified from the session cookie; it implements the `WorkspaceStore` tag from
`packages/logic`. The browser has no Firestore access at all —
`firestore.rules` deny every client read/write. See
[client-data-access.md](./client-data-access.md) before touching this area.
