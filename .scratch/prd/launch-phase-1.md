# PRD: Launch Phase 1 - Opening the Dojo

## Problem Statement

Competitive Pokémon TCG players lack a centralized, structured resource for learning advanced game logic. While there is demand for an interactive "Decision Trainer," building the entire simulator before validating market interest or establishing brand authority is a high-risk strategy. The project needs an initial public footprint to capture early interest, validate the brand ("PokeDojo"), and build an audience via a waitlist and high-value free content (SEO).

## Solution

"Launch Phase 1: Opening the Dojo" will be the initial public release of PokeDojo. It will serve three primary functions:
1.  **Brand Introduction:** A high-conversion landing page outlining the PokeDojo mission (Algorithmic Instruction & Gym-based Progression).
2.  **Trust & SEO Building:** A public, searchable "TCG Developer Glossary" that translates expert slang into actionable game logic (derived from our existing `concepts.json`).
3.  **Audience Capture:** An email waitlist integration tied to an external distribution service (e.g., Loops.so or Lemon Squeezy's audience tools) to capture "Day 1 Interest" and facilitate content marketing.

## User Stories

1. As a prospective user, I want to visit the landing page, so that I can understand the unique value proposition of PokeDojo compared to traditional coaching.
2. As a prospective user, I want to see a preview or description of the "Jump Start" interactive feature, so that I understand what I am waiting for.
3. As an interested player, I want to join an email waitlist by providing my email address, so that I can receive updates and early access notifications.
4. As a TCG learner, I want to browse a structured glossary of advanced terms (e.g., "Uptrading", "Check-Step KO"), so that I can immediately improve my understanding of competitive logic.
5. As a TCG learner, I want to search the glossary for specific terms, so that I can quickly find definitions and developer rules.
6. As the platform owner, I want waitlist signups to be automatically synced to an email distribution service, so that I can easily send newsletters and marketing updates.
7. As a prospective user, I want to be able to create a basic account using Google Cloud Identity, so that my profile is ready when the "Jump Start" features launch.

## Implementation Decisions

- **Framework:** The application will be built using the Remix (SSR) framework in `apps/web` to ensure optimal SEO for the glossary and landing pages.
- **Database & ORM:** `packages/db` will utilize Drizzle ORM connected to an AlloyDB (PostgreSQL) instance. Initial tables will be strictly limited to `Users` (for Auth/Profiles/Waitlist status).
- **Content Management (CMS):** The Glossary and marketing content will be built using local **MDX (Markdown with React components)**. This provides zero-latency SEO and avoids the overhead of building a custom admin dashboard or hosting a headless CMS (like Strapi) during Phase 1.
- **Styling:** Tailwind CSS and `shadcn/ui` components will be used in `packages/ui` to establish a clean, premium, "developer-academy" aesthetic.
- **Mailing List Integration:** A robust email distribution service (such as Loops.so or equivalent) will be integrated. The Remix action for the waitlist form will validate the email via Zod and ping the external API to subscribe the user.
- **Authentication:** Google Cloud Identity Platform (GCIP) will handle basic user sign-ups, establishing the foundation for future premium entitlements.
- **Monorepo Structure:** The implementation will strictly follow the established Turborepo structure, ensuring clear separation of concerns (UI, DB, Web).

## Testing Decisions

- **Philosophy:** Adhere to the "Testing Trophy" methodology, focusing on behavioral integration tests and critical path E2E tests over brittle implementation details.
- **Modules to Test:**
    - The Waitlist Form action (Integration test mocking the external email API).
    - The Glossary Search functionality (Integration test verifying DOM updates based on query parameters).
    - User flow from Landing Page -> Waitlist Signup (E2E test via Playwright).
- **Tooling:** Vitest for unit/integration testing (with React Testing Library) and Playwright for E2E testing.

## Out of Scope

- The interactive "Decision Trainer" or XState simulation logic.
- Complex user dashboards or progress tracking.
- E-commerce fulfillment or Lemon Squeezy billing integration (to be added in a subsequent phase).
- Dynamic data ingestion from PTCGL logs (The Oracle).

## Further Notes

- The glossary content will be statically seeded from our existing `docs/knowledge-base/concepts.json` for the MVP to minimize initial database complexity.
- The design should heavily lean into the "PokeDojo" gym theme while strictly avoiding trademarked terms (e.g., "Pokémon") in the branding UI.
