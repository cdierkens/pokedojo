# Technical Spec: Core Ingestion Pipeline (Effect-TS Edition)

This spec defines the implementation details for Pipeline 1 (Registry) and Pipeline 3 (Meta) using **Effect-TS**.

## 1. Domain Types & Schemas (`@effect/schema`)

We will use `@effect/schema` for all API boundary validation.

### `CardRegistry` Schemas (Powered by Scrydex)
The registry pulls from `api.scrydex.com/pokemon/v1/cards`.
- `ScrydexImageSchema`: `{ type: string, small: string, medium: string, large: string }`
- `ScrydexExpansionSchema`: `{ id: string, name: string, series: string, code: string }`
- `ScrydexAttackSchema`: `{ name: string, cost: string[], converted_energy_cost: number, damage: string, text: string }`
- `ScrydexAbilitySchema`: `{ name: string, text: string, type: string }`
- `ScrydexCardSchema`: Struct matching the Scrydex card object (includes `id`, `name`, `supertype`, `subtypes`, `types`, `hp`, `rules`, `regulation_mark`, `images` array, and `expansion`).
- `PokeDojoCardSchema`: Our normalized domain model for Firestore (maps `expansion` to `set` and `images[0]` to `images` for backwards compatibility).

### `MetaSync` Schemas
- `LimitlessTournamentSchema`: `id`, `name`, `date`.
- `LimitlessStandingSchema`: `rank`, `player`, `deck: { list: string }`.

## 2. Effect Services (Layers & Tags)

We will define Services to handle external dependencies.

### `HttpClient`
Use `@effect/platform/HttpClient` for all network requests.

### `CardRegistryService`
```typescript
interface CardRegistryService {
  readonly syncStandardCards: (query: string) => Effect<number, FetchError | ParseError | DbError, never>
}
```
*Note: Scrydex requires an API key passed via the `Authorization: Bearer <token>` header.*

### `MetaSyncService`
```typescript
interface MetaSyncService {
  readonly syncRecentTournaments: () => Effect<number, FetchError | ParseError | DbError, never>
}
```

## 3. Error Model

Failure is represented by a tagged union of Error classes:
- `FetchError`: Network or HTTP failure.
- `ParseError`: Schema validation failure.
- `DbError`: Firestore write failure.
- `AuthError`: API Authentication failure.

## 4. Pipeline Workflow (`Effect.gen`)

Example for Registry Sync:
1.  **Auth Check:** Verify `SCRYDEX_API_KEY` exists.
2.  **Fetch:** `HttpClient.get('https://api.scrydex.com/pokemon/v1/cards?q=...')` with Bearer token -> returns `Effect<Response, FetchError, HttpClient>`.
3.  **Json:** `response.json` -> returns `Effect<unknown, FetchError, never>`.
4.  **Validate:** `S.decodeUnknown(S.Struct({ data: S.Array(ScrydexCardSchema) }))` -> returns `Effect<Card[], ParseError, never>`.
5.  **Transform:** Pure mapping to `PokeDojoCardSchema`.
6.  **Persist:** `Db.batchWrite(cards)` -> returns `Effect<void, DbError, DbClient>`.


## 5. Implementation Roadmap

1.  **Refactor Schemas:** Update `apps/ingest/src/schemas.ts` to reflect the Scrydex API.
2.  **Refactor Registry:** Update `apps/ingest/src/registry.ts` to hit the new endpoint and remove API key dependencies.
3.  **Implement Meta:** `apps/ingest/src/meta.ts` as an Effect pipeline.
