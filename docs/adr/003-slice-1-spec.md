# ADR 003: Slice 1 Technical Specification (Foundation)

## Status
Proposed

## Context
We need to establish the foundational monorepo structure, shared configurations, and UI library for PokeDojo Launch Phase 1. This must be "AI-First" (predictable types/schemas) and support future scalability (localization, theming).

## Decisions

### 1. Monorepo Structure (Turborepo + pnpm)
*   `apps/web`: Remix (SSR) storefront and training hub.
*   `packages/ui`: Shared component library using shadcn/ui.
*   `packages/config`: Centralized TS, ESLint, and Tailwind configurations.
*   `packages/types`: Zod-first domain model and TypeScript interfaces.

### 2. Styling & Theming
*   **Engine:** Tailwind CSS.
*   **Theming:** CSS Variables via shadcn/ui.
*   **Mode:** Dark mode by default ("Dojo Dark").
*   **Utilities:** `tailwind-merge` and `clsx` for dynamic class management.

### 3. Localization (i18n)
*   **Engine:** `remix-i18next`.
*   **Storage:** JSON-based translations in `packages/logic` or `apps/web/public/locales`.
*   **Targets:** English (Primary) + scaffolded support for Japanese/Spanish.

### 4. Implementation Strategy (The Tracer Bullet)
To verify the foundation, we will implement a vertical slice:
1.  Define `BrandName` in `packages/types`.
2.  Build `<BrandLogo />` in `packages/ui` using the shared type.
3.  Render `<BrandLogo />` on the Remix `/` route in `apps/web`.
4.  Verify via Playwright E2E test.

## Verification (Definition of Done)
*   [ ] Turborepo task runner (`build`, `dev`, `lint`) works across all packages.
*   [ ] Tailwind classes from `packages/ui` are correctly purged and rendered in `apps/web`.
*   [ ] Shared types are correctly imported and enforced across package boundaries.
*   [ ] Playwright test passes, confirming the end-to-end rendering path.
