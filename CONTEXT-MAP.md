# PokeDojo Context Map

This monorepo is divided into distinct logic domains.

| Path | Context | Description |
| :--- | :--- | :--- |
| `/` | [Global](./CONTEXT.md) | High-level vision and business logic. |
| `apps/web` | [Web App](./apps/web/CONTEXT.md) | The Remix storefront and "Jump Start" UI. |
| `apps/ingest` | [The Oracle](./apps/ingest/CONTEXT.md) | LLM-powered log parsing and data ingestion. |
| `packages/logic` | [Logic Engine](./packages/logic/CONTEXT.md) | The pure TCG rule engine and shared logic. |
| `packages/types` | [Domain Model](./packages/types/CONTEXT.md) | Zod schemas and shared TypeScript types. |
