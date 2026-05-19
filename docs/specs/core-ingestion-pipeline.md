# Technical Spec: Core Ingestion Pipeline (Effect-TS Edition)

This spec defines the implementation details for Pipeline 1 (Registry) and Pipeline 3 (Meta) using **Effect-TS**.

## 1. Domain Types & Schemas (`@effect/schema`)

We will use `@effect/schema` for all API boundary validation.

### `CardRegistry` Schemas (Powered by TCGdex.dev)
The registry pulls from `api.tcgdex.net/v2/en/cards`.
- `TcgDexCardSchema`: Struct matching the TCGdex card object (includes `id`, `name`, `category`, `localId`, `image`, `regulationMark`, `hp`, `types`, `stage`, `attacks`, `abilities`, `set`, and `legal`).
- `PokeDojoCardSchema`: Our normalized domain model for Firestore.

### `MetaSync` Schemas (Powered by Play Limitless)
- `LimitlessTournamentSchema`: `id`, `name`, `date`, `game`, `format`, `players`.
- `LimitlessStandingSchema`: `name`, `placing`, `player`, `decklist`, `deck`.

## 2. Effect Services (Layers & Tags)

We will define Services to handle external dependencies.

### `HttpClient`
Use `@effect/platform/HttpClient` for all network requests.

### `RegistryService`
```typescript
interface RegistryService {
  readonly syncStandardCards: () => Effect<number, FetchError | ParseError | DbError, HttpClient.HttpClient>
}
```

### `MetaService`
```typescript
interface MetaService {
  readonly syncRecentTournaments: (days: number) => Effect<number, FetchError | ParseError | DbError, HttpClient.HttpClient>
}
```

## 3. Error Model

Failure is represented by a tagged union of Error classes:
- `FetchError`: Network or HTTP failure.
- `ParseError`: Schema validation failure.
- `DbError`: Firestore write failure.

## 4. Pipeline Workflow (`Effect.gen`)

Example for Registry Sync:
1.  **Fetch IDs:** `HttpClient.get('https://api.tcgdex.net/v2/en/cards?regulationMark=H')` -> returns `Effect<CardSummary[], FetchError, HttpClient>`.
2.  **Fetch Details:** Parallel `Effect.forEach` to fetch full metadata for each card ID.
3.  **Validate:** `S.decodeUnknown(TcgDexCardSchema)` for each card.
4.  **Batch:** `Array.chunksOf(cards, 500)` for Firestore batching.
5.  **Persist:** `Db.batchWrite(chunk)` -> returns `Effect<void, DbError, never>`.

## 5. Implementation Roadmap

1.  **Sync Registry:** Build `RegistryService` to pull Standard-legal cards (Marks H, I, J).
2.  **Sync Meta:** Build `MetaService` to pull recent tournament results from Play Limitless API.
3.  **Deploy:** Schedule as Cloud Run Jobs.
