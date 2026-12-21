# Version Baseline

> Generated: 2026-12-21  
> Source: `pnpm-workspace.yaml` catalog + `pnpm-lock.yaml` resolved versions + per-package `package.json` files

This document is the single source of truth for dependency versions in this repo. All pattern files, agent guidance, and coding standards MUST target these exact versions.

## Core Frameworks

| Package | Version | Status | Notes |
|---------|---------|--------|-------|
| `effect` | **3.21.2** | Stable | Catalog-managed. All Effect code must target 3.x API surface, NOT v4 |
| `@effect/platform` | **0.96.1+** | Stable | Used in `apps/ingest`. Pinned in ingest, catalog elsewhere |
| `@effect/platform-node` | **0.106.0+** | Stable | Used in `apps/ingest` |
| `react-router` | **8.3.1** | Stable | Replaces @remix-run/* packages. Core framework for routing, loaders, actions |
| `@react-router/dev` | **8.3.1** | Stable | Vite plugin and dev tools |
| `@react-router/node` | **8.3.1** | Stable | Node.js runtime adapter |
| `@react-router/express` | **8.3.1** | Stable | Express adapter for the production server (`apps/web/server.js`) |
| `@react-router/fs-routes` | **8.3.1** | Stable | File-based route conventions |
| `react` | **19.2.8** | Stable | Catalog-managed |
| `react-dom` | **19.2.8** | Stable | Catalog-managed |

## Build & Tooling

| Package | Version | Status | Notes |
|---------|---------|--------|-------|
| `typescript` | **5.9.3** | Stable | Catalog-managed |
| `vite` | **7.3.6** | Stable | Catalog-managed |
| `vitest` | **4.1.7** | Stable | Catalog-managed |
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
| `lucide-react` | **0.577.0** | Stable | Catalog-managed |

## Data & Validation

| Package | Version | Status | Notes |
|---------|---------|--------|-------|
| `@effect/schema` | *(bundled with effect 3.21.2)* | Stable | Primary validation library. Replaces Zod per AGENTS.md |
| `zod` | **4.4.3+** | Legacy | Present but being migrated to `@effect/schema`. Do NOT add new Zod usage |
| `zodix` | **0.4.4+** | Legacy | Being migrated. Do NOT add new Zod usage |
| `@google-cloud/firestore` | **8.6.0+** | Stable | Used in `apps/web` and `packages/db` |
| `@grpc/grpc-js` | **1.14.4** | Stable | Used in `apps/web` |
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
| `xstate` | **5.31.1** | Stable | Scenario player state machines |
| `@xstate/react` | **6.1.0** | Stable | React bindings for XState |

## Infrastructure

| Package | Version | Status | Notes |
|---------|---------|--------|-------|
| `@pulumi/pulumi` | **3.242.0+** | Stable | Used in `infra/` |
| `@pulumi/gcp` | **9.23.0+** | Stable | Used in `infra/` |
| `commander` | **14.0.3+** | Stable | Used in `apps/ingest` for CLI |
| Google Chrome (`google-chrome-stable`) | **154.0.8037.97** | Pinned | `CHROME_VERSION` in `apps/ingest/Dockerfile`; Google's deb pool keeps ~11 majors, so bump before it 404s |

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
| `@types/node` | **24.12.4** | Stable | Catalog-managed |
| `@types/react` | **19.2.15** | Stable | Catalog-managed |
| `@types/react-dom` | **19.2.3** | Stable | Catalog-managed |

## Version Mismatches & Tensions

### 1. React Router v8 (no @remix-run/*)
- All routing is `react-router` v8.3.1. The `@remix-run/*` packages and the `remix` companion package are **gone** — do not import from either.
- v8 is ESM-only, requires Node 22.22+/React 19.2.7+/Vite 7+, and has middleware enabled by default.
- `meta` functions use `loaderData` (not `data`); `react-router-dom` is removed (use `react-router/dom` for DOM APIs).

### 2. Zod vs @effect/schema
- AGENTS.md mandates `@effect/schema` replaces Zod
- `zod` 4.4.3 and `zodix` 0.4.4 still present in `apps/web`
- **Impact:** Agents should prefer `@effect/schema` for new code. Existing Zod usage should be migrated.

### 3. Tailwind v3 (not v4)
- `tailwindcss`: **3.4.19**
- **Impact:** Public Tailwind docs default to v4. Agents must NOT use v4 syntax (e.g., `@theme`, CSS-first config). v3 uses `tailwind.config.ts` and `@apply`.

### 4. Effect v3 (not v4)
- `effect`: **3.21.2**
- **Impact:** Public Effect docs and blog posts increasingly reference v4. Agents must NOT use v4 APIs. Key differences: `@effect/schema` is bundled in v3, not a separate import in some cases.

### 5. ESLint 10
- `eslint`: **10.4.0** with `typescript-eslint` **8.59.4** (root devDeps)
- **Impact:** Follow the repo's flat config; public docs for older `.eslintrc` formats do not apply.

### 6. Vitest version split
- `vitest`: **4.1.7** catalog-managed across apps and packages
- `packages/types` still specifies `^2.1.8` (lock resolves **2.1.9**)
- **Impact:** Tests in `packages/types` run on Vitest 2. Keep shared test helpers compatible with either version until that package is migrated.

## Catalog Management

All catalog-managed versions are defined in `pnpm-workspace.yaml` under `catalogs.default` (mirrored in `pnpm-lock.yaml`). To update:
1. Edit the catalog specifier in `pnpm-workspace.yaml` (e.g., change `^19.2.7` to `^20.0.0`)
2. Run `pnpm install` to resolve
3. Commit the updated `pnpm-lock.yaml`
4. Update this document
