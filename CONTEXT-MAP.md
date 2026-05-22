# PokeDojo Context Map

This monorepo is divided into distinct logic domains.

| Path | Context | Description |
| :--- | :--- | :--- |
| `/` | [Global](./CONTEXT.md) | High-level vision and business logic. |
| `apps/web` | Web App | React Router v7 SSR app — "Jump Start" training UI + glossary + articles. |
| `apps/ingest` | The Oracle | LLM-powered log parsing and data ingestion (Effect + Node.js). |
| `packages/logic` | Logic Engine | Pure TCG rule engine — term extraction, frequency analysis, search. NO side effects. |
| `packages/types` | Domain Model | Effect Schemas and shared TypeScript types. Source of truth for data shapes. |
| `packages/db` | Database | Firestore client, queries, and seed data. Uses Effect services and layers. |
| `packages/ui` | UI Components | Shared React + Tailwind design system components. |
| `packages/config` | Config | Shared ESLint, Tailwind, and TypeScript configuration. |
| `infra` | Infrastructure | Pulumi IaC for GCP (Cloud Run, Firestore, etc.). |
