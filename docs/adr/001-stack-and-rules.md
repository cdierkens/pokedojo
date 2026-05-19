# TCG Hub: Architectural Decision Records (ADR)

This folder tracks the foundational technical decisions for the project.

## Current Architecture Stack

*   **Monorepo:** Turborepo + pnpm
*   **Frontend:** Remix (React)
*   **Styling:** Tailwind CSS + shadcn/ui
*   **Database:** AlloyDB (PostgreSQL) + Drizzle ORM
*   **Auth:** Google Cloud Identity Platform (GCIP)
*   **Billing & Affiliates:** Lemon Squeezy (Merchant of Record). Handles global tax compliance and provides a turn-key affiliate portal for pro partners.
*   **IaC:** Pulumi (TypeScript)
*   **Validation:** Zod (Source of Truth for types)
*   **State:** Remix Loaders/Actions + Zustand (Global UI State) + XState (Decision Trainer Simulation Loops)
*   **Compute:** Cloud Run (Services & Jobs)
*   **CI/CD:** GitHub Actions

## Strategic Rules

1.  **AI-First Schema:** Define Zod schemas and Drizzle tables before UI implementation.
2.  **Module Isolation:** Keep TCG logic in `packages/logic` separate from UI to allow for testing and portability.
3.  **Scale to Zero:** All GCP services must be configured to scale to zero whenever possible to minimize burn.
