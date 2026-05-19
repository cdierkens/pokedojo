# Version Baseline

> Generated: 2026-05-19  
> Source: `pnpm-lock.yaml` catalog + per-package `package.json` files

This document is the single source of truth for dependency versions in this repo. All pattern files, agent guidance, and coding standards MUST target these exact versions.

## Core Frameworks

| Package | Version | Status | Notes |
|---------|---------|--------|-------|
| `effect` | **3.21.2** | Stable | Catalog-managed. All Effect code must target 3.x API surface, NOT v4 |
| `@effect/platform` | **0.96.1+** | Stable | Used in `apps/ingest`. Pinned in ingest, catalog elsewhere |
| `@effect/platform-node` | **0.106.0+** | Stable | Used in `apps/ingest` |
| `remix` | **3.0.0-beta.0** | **BETA** | Only in `apps/web` and `packages/ui`. Core `@remix-run/*` packages are 2.17.4 |
| `@remix-run/node` | **2.17.4** | Stable | Catalog-managed |
| `@remix-run/react` | **2.17.4** | Stable | Catalog-managed |
| `@remix-run/serve` | **2.17.4** | Stable | Catalog-managed |
| `@remix-run/dev` | **2.17.4** | Stable | Catalog-managed |
| `@remix-run/eslint-config` | **2.17.4+** | Stable | Pinned (not catalog) |
| `@remix-run/testing` | **2.17.4+** | Stable | Pinned (not catalog) |
| `react` | **19.2.6** | Stable | Catalog-managed |
| `react-dom` | **19.2.6** | Stable | Catalog-managed |

## Build & Tooling

| Package | Version | Status | Notes |
|---------|---------|--------|-------|
| `typescript` | **5.9.3** | Stable | Catalog-managed |
| `vite` | **6.4.2** | Stable | Catalog-managed |
| `vitest` | **2.1.9** | Stable | Catalog-managed |
| `turbo` | **2.9.14** | Stable | Root devDep |
| `esbuild` | **0.28.0** | Stable | Pinned |
| `eslint` | **10.4.0** | Stable | Pinned |
| `prettier` | **3.8.3** | Stable | Root devDep |
| `tsx` | **4.22.3+** | Stable | Used in `apps/ingest` |

## Styling

| Package | Version | Status | Notes |
|---------|---------|--------|-------|
| `tailwindcss` | **3.4.19** | Stable | Catalog-managed. v3, NOT v4 |
| `@tailwindcss/typography` | **0.5.19+** | Stable | Pinned |
| `tailwind-merge` | **3.6.0+** | Stable | Used in `packages/ui` |
| `tailwindcss-animate` | **1.0.7+** | Stable | Used in `packages/ui` |
| `autoprefixer` | **10.5.0+** | Stable | Pinned |
| `postcss` | **8.5.15+** | Stable | Pinned |
| `clsx` | **2.1.1+** | Stable | Used in `packages/ui` |
| `lucide-react` | **0.473.0** | Stable | Catalog-managed |

## Data & Validation

| Package | Version | Status | Notes |
|---------|---------|--------|-------|
| `@effect/schema` | *(bundled with effect 3.21.2)* | Stable | Primary validation library. Replaces Zod per AGENTS.md |
| `zod` | **4.4.3+** | Stable | Present in `apps/web` and `packages/types`. Tension with AGENTS.md mandate — `@effect/schema` should be preferred |
| `zodix` | **0.4.4+** | Stable | Used in `apps/web` for Remix+Zod integration |
| `@google-cloud/firestore` | **8.6.0+** | Stable | Used in `apps/web` and `packages/db` |
| `@grpc/grpc-js` | **1.14.3+** | Stable | Used in `apps/web` |
| `google-gax` | **5.0.6+** | Stable | Used in `apps/web` |
| `protobufjs` | **8.4.0+** | Stable | Used in `apps/web` |

## Content & Markdown

| Package | Version | Status | Notes |
|---------|---------|--------|-------|
| `gray-matter` | **4.0.3+** | Stable | Used in `apps/web` |
| `markdown-to-jsx` | **9.8.0+** | Stable | Used in `apps/web` |
| `react-markdown` | **10.1.0+** | Stable | Used in `apps/web` |
| `remark-gfm` | **4.0.1+** | Stable | Used in `apps/web` |
| `cheerio` | **1.2.0+** | Stable | Used in `apps/ingest` |
| `isbot` | **5.1.40+** | Stable | Used in `apps/web` |

## State Machines

| Package | Version | Status | Notes |
|---------|---------|--------|-------|
| `xstate` | *(see note)* | — | Referenced in CONTEXT.md but not found in lockfile — needs verification |

## Infrastructure

| Package | Version | Status | Notes |
|---------|---------|--------|-------|
| `@pulumi/pulumi` | **3.242.0+** | Stable | Used in `infra/` |
| `@pulumi/gcp` | **9.23.0+** | Stable | Used in `infra/` |
| `commander` | **14.0.3+** | Stable | Used in `apps/ingest` for CLI |

## Testing & Storybook

| Package | Version | Status | Notes |
|---------|---------|--------|-------|
| `@playwright/test` | **1.60.0+** | Stable | E2E testing |
| `@testing-library/react` | **16.3.2+** | Stable | Component testing |
| `@testing-library/jest-dom` | **6.9.1+** | Stable | Jest DOM matchers |
| `@testing-library/dom` | **10.4.1+** | Stable | DOM testing |
| `jsdom` | **29.1.1+** | Stable | Test environment |
| `storybook` | **8.6.18** | Stable | Root devDep |
| `@storybook/*` | **8.6.x** | Stable | Various addons |

## Type Definitions

| Package | Version | Status | Notes |
|---------|---------|--------|-------|
| `@types/node` | **22.19.19** | Stable | Catalog-managed |
| `@types/react` | **19.2.14** | Stable | Catalog-managed |
| `@types/react-dom` | **19.2.3** | Stable | Catalog-managed |

## Version Mismatches & Tensions

### 1. Remix: Two separate packages
- `@remix-run/*` packages: **2.17.4** (stable) — Core Remix framework (loaders, actions, routes, forms). There is NO 3.0.0-beta.0 of `@remix-run/react` — it doesn't exist.
- `remix` package: **3.0.0-beta.0** (beta) — A **separate utility library** with data-schema, data-table, auth, session, middleware, etc. This is NOT "Remix v3" — it's a companion package.
- **Impact:** Use `@remix-run/*` for all route/data loading. The `remix` package's `data-schema`, `data-table`, `auth`, and `session` APIs compete with our chosen stack (`@effect/schema`, Drizzle, Effect-based auth). Agents should NOT use them.
- **Note:** `remix` 3.0.0-beta.0 includes its own `data-schema`, `data-table`, `auth`, `session`, and `fetch-router` APIs. These compete with our chosen stack (`@effect/schema`, Drizzle ORM, custom auth). Agents should NOT use `remix/data-schema`, `remix/data-table`, or `remix/auth` — use Effect Schema, Drizzle, and Effect-based auth instead.

### 2. Zod vs @effect/schema
- AGENTS.md mandates `@effect/schema` replaces Zod
- `zod` 4.4.3 and `zodix` 0.4.4 still present in `apps/web` and `packages/types`
- **Impact:** Agents should prefer `@effect/schema` for new code. Existing Zod usage should be migrated.

### 3. Tailwind v3 (not v4)
- `tailwindcss`: **3.4.19**
- **Impact:** Public Tailwind docs default to v4. Agents must NOT use v4 syntax (e.g., `@theme`, CSS-first config). v3 uses `tailwind.config.ts` and `@apply`.

### 4. Effect v3 (not v4)
- `effect`: **3.21.2**
- **Impact:** Public Effect docs and blog posts increasingly reference v4. Agents must NOT use v4 APIs. Key differences: `@effect/schema` is bundled in v3, not a separate import in some cases.

### 5. ESLint config version drift
- `@remix-run/eslint-config`: pinned at `^2.17.4` (not catalog)
- `eslint`: **10.4.0** (very recent, may have compatibility issues with older eslint configs)
- **Impact:** Monitor for lint rule conflicts.

## Worktree Divergence

The `.worktrees/glossary-rework/` worktree has **different versions**:
- `@remix-run/*`: **2.9.0** (vs main's 2.17.4)
- This is expected for a feature branch but agents working on main should NOT use these versions.

## Catalog Management

All catalog-managed versions are defined in `pnpm-lock.yaml` under `catalogs.default`. To update:
1. Edit the catalog specifier in the relevant `package.json` (e.g., change `^3.12.0` to `^4.0.0`)
2. Run `pnpm install` to resolve
3. Commit the updated `pnpm-lock.yaml`
4. Update this document
