# PokeDojo Context

## Vision
PokeDojo is an interactive training platform for the Pokémon TCG. It bridges the gap between expert intuition and learner execution by codifying game strategy into "Developer-Style" logic rules.

## The Core Product: Jump Start
**Jump Start** is the foundational onboarding path. It uses interactive, board-state "Scenarios" to teach fundamental game algorithms:
1.  **Sequencing:** The order of operations to maximize information and resources.
2.  **Prize Mapping:** Visualizing the path to 6 prizes before the game begins.
3.  **Thinning & Compaction:** Managing deck and hand health to resist disruption.

## The Three Pillars
1.  **The Oracle (Ingest):** An LLM-powered pipeline that transforms raw PTCGL logs into structured `.jsonl` data and sequencing audits.
2.  **The Lab (Instruction):** The "Jump Start" training hub. A React Router v7 simulator using XState to guide users through "Decision Scenarios."
3.  **The Depot (E-Commerce):** A direct-to-consumer fulfillment service for **Master Kits** (60-card meta decks), funded by SaaS subscription revenue.

## Domain Language
*   **Gym:** A learning module or milestone within **The Lab**.
*   **The Oracle:** The ingest/data processing engine.
*   **Master Kits:** Curated, 60-card competitive decks sold through **The Depot**.
*   **Uptrading:** Forcing a positive prize-exchange ratio.
*   **Check-Step KO:** Knocking out a target between turns to enable a double-KO turn.

## Terminology Mapping (Internal → Public)

Internal inspiration draws from software engineering metaphors. These MUST NOT appear in user-facing content.

| Internal (docs/code only) | Public (user-facing) | Notes |
|---------------------------|---------------------|-------|
| Developer Rule | Dojo Discipline | Glossary rule headings |
| Algorithmic instruction | Structured training | Homepage copy |
| Developer-Style logic rules | *(internal only)* | CONTEXT.md — never rendered |
| Game algorithms | Training sequences | If user-facing |
| State object / mutation | Board position / change | Glossary content |
| Deck array | Deck | Glossary content |
| Decouple dependencies | Resolve conflicts | Glossary content |
| Functions (code sense) | Roles | Glossary content |
| Logical capacity | Strategic capacity | Glossary content |

**Rule:** If a term would confuse a 14-year-old TCG player, it doesn't belong in the UI.

## Engineering Workflow (The Bible)
All development in PokeDojo MUST follow the codified SDLC: **Plan -> PRD -> Issues -> Spec -> Implement**.
*   See [docs/sdlc.md](./docs/sdlc.md) for the detailed execution rules.
*   Strict adherence to this flow ensures traceability, quality, and AI-alignment.

## Tech Stack
*   **Monorepo:** Turborepo + pnpm
*   **App:** React Router v7 (SSR) on Google Cloud Run
*   **Database:** Firestore (Google Cloud)
*   **Validation:** Effect Schema (`@effect/schema`)
*   **Side Effects:** Effect-TS 3.21.2
*   **Simulation:** XState 5.31.1
*   **IaC:** Pulumi (TypeScript)
