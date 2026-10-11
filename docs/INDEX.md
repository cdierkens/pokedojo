# PokeDojo — Project Index

> **Start here.** This is the single source of truth for navigating the PokeDojo project.
> Last updated: 2026-05-31

---

## 🧭 Quick Orientation

PokeDojo is an interactive training platform for competitive Pokémon TCG. It teaches strategy through algorithmic instruction — "the Josh Comeau for Pokémon TCG."

**Two-tier product:**
- **The Archive (Free):** SEO-driven content — glossary, articles, newsletter, explainers
- **The Dojo (Paid, $5/mo):** Interactive training — Decision Trainer, Deck Analyzer, progress tracking

**Three engines power it:**
| Engine | Package | Purpose |
|--------|---------|---------|
| **The Oracle** | `apps/ingest` | LLM-powered data pipeline — scraping, transformation, scenario generation |
| **The Lab** | `apps/web` | React Router v7 SSR app — training UI, glossary, articles |
| **The Depot** | _(future)_ | Direct-to-consumer deck fulfillment |

---

## 📂 Repository Map

| Path | What It Is |
|------|-----------|
| [`CONTEXT.md`](../CONTEXT.md) | Vision, domain language, tech stack |
| [`CONTEXT-MAP.md`](../CONTEXT-MAP.md) | Package → responsibility matrix |
| [`AGENTS.md`](../AGENTS.md) | AI agent instructions and constraints |
| `apps/web` | React Router v7 SSR app (Cloud Run) |
| `apps/ingest` | Data pipeline CLI (Effect + Node.js) |
| `packages/db` | Firestore client, queries, seed data |
| `packages/types` | Effect Schemas, shared types |
| `packages/logic` | Pure business logic (NO side effects) |
| `packages/ui` | Shared React + Tailwind components |
| `packages/ingest-framework` | Reusable ingest pipeline primitives |
| `packages/config` | Shared ESLint, Tailwind, TS config |
| `infra` | Pulumi IaC (GCP) |

---

## 📋 Feature Status

### The Lab (`apps/web`) — Public-Facing App

| Feature | Status | Docs |
|---------|--------|------|
| Landing Page / Brand | 🟢 Built | [PRD: Launch Phase 1](https://github.com/cdierkens/pokedojo/issues/2) |
| Glossary (10 hand-crafted + 5 generated, searchable) | 🟢 Built | [PRD: Launch Phase 1](https://github.com/cdierkens/pokedojo/issues/2) |
| Articles (7 MDX files, full rendering) | 🟢 Built | — |
| Academy (24 archived guides from JustinBasil) | 🟢 Built | — |
| Newsletter (Firestore-backed editions viewer) | 🟢 Built | [PRD: Dojo Dispatch](https://github.com/cdierkens/pokedojo/issues/65) |
| Waitlist / Email Capture (Loops.so + DB) | 🟢 Built | [PRD: Launch Phase 1](https://github.com/cdierkens/pokedojo/issues/2) |
| Deck Check (TCGdex legality validation) | 🟢 Built | [PRD: Deck Health Auditor](https://github.com/cdierkens/pokedojo/issues/12) |
| Scenario Player (interactive, XState) | 🟢 Built | [Play Like a Pro v2](specs/play-like-a-pro-v2.md) |
| Gyms Index (listing/progression) | 🟡 Partial | Hardcoded mock data — needs real Firestore query |
| Card Search (Toolbelt) | 🟢 Built | [Card Function Search](specs/2026-08-18-card-function-search.md) + [repair](specs/2026-08-22-card-function-search-repair.md) |
| Auth (anonymous-first, account page) | 🟢 Built | [ADR 0007](adr/0007-firebase-client-writes-for-workspaces.md) |
| Subscription / Paywall | ⭕ Planned | — |

### The Oracle (`apps/ingest`) — Data Pipeline

| Feature | Status | Docs |
|---------|--------|------|
| Card Registry (TCGdex sync) | 🟢 Built | [Core Ingestion Pipeline](specs/core-ingestion-pipeline.md) |
| BigQuery Raw Items Store | 🟢 Built | [Cloud Ingest Pipeline](specs/2025-05-23-cloud-ingest-pipeline.md) |
| 10 Data Sources (Limitless, YouTube, PokéBeach, etc.) | 🟢 Built | [Ingest Framework](specs/2025-05-22-ingest-framework.md) |
| Newsletter Curation (Gemini: cluster→rank→write) | 🟢 Built | [PRD: Dojo Dispatch](https://github.com/cdierkens/pokedojo/issues/65) |
| Transformer Framework (multi-pass LLM pipeline) | 🟢 Built | [Transformer Framework](specs/2026-05-27-transformer-framework.md) |
| Pipeline Orchestrator (dispatch + worker + Cloud Tasks) | 🟢 Built | [Pipeline Orchestrator](specs/2026-05-28-pipeline-orchestrator.md) |
| Context Grounding (decklist fetch + Vertex AI cache) | 🟢 Built | [Context Grounding](specs/2026-05-29-context-grounding.md) |
| Decision Trainer Pipeline (3-pass: extract→annotate→scenario) | 🟢 Built | [Game Event Taxonomy](https://github.com/cdierkens/pokedojo/issues/98) |
| Glossary Extraction (LLM) | 🟢 Built | Not integrated into main loop |
| Web Scraping (browser-based) | ⚠️ Risk | Works locally, **blocked on Cloud Run** — see Risks below |
| Scenario Approval CLI | 🟢 Built | `pnpm promote` / approve-scenarios command |

### Infrastructure

| Feature | Status | Docs |
|---------|--------|------|
| GCP Project + Cloud Run (dev + prod) | 🟢 Built | [Infrastructure](infrastructure.md) |
| Firestore (dev/prod with env scoping) | 🟢 Built | [Firestore Env Scoping](superpowers/specs/2026-05-21-firestore-env-scoping-design.md) |
| BigQuery (raw items + pipeline intermediates) | 🟢 Built | [Infrastructure](infrastructure.md) |
| Cloud Tasks (ingest queue, rate-limited) | 🟢 Built | [Infrastructure](infrastructure.md) |
| Pulumi IaC (full stack) | 🟢 Built | [Infrastructure](infrastructure.md) |
| CI/CD (typecheck, lint, test, conditional deploy) | 🟢 Built | `.github/workflows/ci.yml` |
| Seed Pipeline (dev data) | 🟢 Built | [Seed Pipeline](superpowers/plans/2026-05-21-seed-pipeline.md) |
| E2E Tests in CI | 🟡 Partial | Workflow exists but emulator reliability issues |

### ⚠️ Known Risks

| Risk | Impact | Mitigation |
|------|--------|------------|
| Browser scraping blocked on Cloud Run | 4/10 sources (PokéBeach, Pokemon.com, Twitter, Reddit) cannot auto-collect | Run manually on local schedule; consider GCE VM or Cloud Build for scraping |
| Cloud Run image is placeholder ("hello") | Web app not yet deployed from real build | Wire Docker build in CI deploy step |
| Gym index uses hardcoded data | Users can't discover scenarios dynamically | Wire Firestore query for gym listing |

---

## 📖 Documentation by Category

### Vision & Strategy

| Document | Purpose |
|----------|---------|
| [Business Plan](business-plan.md) | Monetization model, competitive moat, value gap |
| [Market Research](market-research.md) | Competitor analysis (Limitless, Metafy, TCGplayer) |
| [Project Roadmap](project-roadmap.md) | ⚠️ **Stale** — use this INDEX instead |
| [Project Ideas](project-ideas.md) | Brainstorm backlog |

### Architecture Decisions (ADRs)

| ADR | Topic |
|-----|-------|
| [001 — Stack & Rules](adr/001-stack-and-rules.md) | Monorepo, Remix, Tailwind, AlloyDB → Firestore |
| [002 — Educational Logic](adr/002-educational-logic.md) | Scenario-first model, sequencing audits |
| [003 — Slice 1 Spec](adr/003-slice-1-spec.md) | Foundation: monorepo structure, shared config, UI library |
| [0014 — Consume npm battle-log parser](adr/0014-consume-npm-battle-log-parser.md) | `@dierkens.dev/ptcgl-battle-log-parser` behind an Effect adapter |

> Only the ADRs above are indexed here. The full, authoritative list is the
> `docs/adr/` directory itself — check it before assuming no ADR exists.

### Technical Specs

| Spec | Date | Status | Domain |
|------|------|--------|--------|
| [Ingest Framework](specs/2025-05-22-ingest-framework.md) | 2025-05-22 | Implemented | Oracle |
| [Card Legality Services](specs/2025-05-22-card-legality-services.md) | 2025-05-22 | Implemented | Oracle |
| [Cloud Ingest Pipeline](specs/2025-05-23-cloud-ingest-pipeline.md) | 2025-05-23 | Implemented | Oracle |
| [Card Sync via Orchestration](specs/2025-05-26-card-sync-via-orchestration.md) | 2025-05-26 | Implemented | Oracle |
| [Core Ingestion Pipeline](specs/core-ingestion-pipeline.md) | — | Implemented | Oracle |
| [Unified Transformer Architecture](specs/unified-transformer-architecture.md) | — | Reference | Oracle |
| [Generalized Ingest Orchestration](specs/2025-07-14-generalized-ingest-orchestration.md) | 2025-07-14 | Draft | Oracle |
| [Transformer Framework](specs/2026-05-27-transformer-framework.md) | 2026-05-27 | Approved | Oracle |
| [Pipeline Orchestrator](specs/2026-05-28-pipeline-orchestrator.md) | 2026-05-28 | Draft | Oracle |
| [Context Grounding](specs/2026-05-29-context-grounding.md) | 2026-05-29 | Draft | Oracle |
| [Local Transcript Backfill](specs/2026-09-06-local-transcript-backfill.md) | 2026-09-06 | Implemented | Oracle |
| [Play Like a Pro v2](specs/play-like-a-pro-v2.md) | — | Draft | Lab |

### Design Documents (Superpowers)

| Design | Date | Status |
|--------|------|--------|
| [PokeDojo MVP Design](superpowers/specs/2026-05-19-pokedojo-mvp-design.md) | 2026-05-19 | Draft |
| [JustinBasil Content Audit](superpowers/specs/2026-05-19-justinbasil-audit.md) | 2026-05-19 | Reference |
| [Firestore Env Scoping](superpowers/specs/2026-05-21-firestore-env-scoping-design.md) | 2026-05-21 | Implemented |

### Implementation Plans

| Plan | Date | Status |
|------|------|--------|
| [Phase 1 Archive Foundation](superpowers/plans/2026-05-19-phase-1-archive-data-foundation.md) | 2026-05-19 | Implemented |
| [Seed Pipeline](superpowers/plans/2026-05-21-seed-pipeline.md) | 2026-05-21 | Implemented |
| [Firestore Env Scoping](superpowers/plans/2026-05-21-firestore-env-scoping-plan.md) | 2026-05-21 | Implemented |
| [Local Transcript Backfill](superpowers/plans/2026-09-06-local-transcript-backfill.md) | 2026-09-06 | Implemented |

### Research & Content

| Document | Purpose |
|----------|---------|
| [Core Concepts (Glossary Source)](knowledge-base/core-concepts.md) | Structured TCG terminology |
| [Ingestion Plan](ingestion-plan.md) | Pipeline architecture for all data sources |
| [Technical Research](technical-research.md) | Simulator options, scraping strategy |
| [Pro Guides](research/pro-guides/) | 14 archetype guides (Meganium, Dragapult, etc.) |
| [Case Studies](research/case-studies/) | Pedagogical research |
| [Match Transcripts](transcripts/) | Turn-by-turn tournament data |

### Engineering & Agent Docs

> **Agent task routing lives in the load-by-task indexes, not this page.**
> Code patterns → `../agent-patterns/README.md`; domain facts & constraints →
> `agents/README.md`. This section lists the individual references.

| Document | Purpose |
|----------|---------|
| [Code patterns index](../agent-patterns/README.md) | Load-by-task routing to Effect / React Router / ingest patterns |
| [Agent reference index](agents/README.md) | Load-by-task routing to domain facts & constraints |
| [Domain grounding](agents/domain-grounding.md) | Card facts, game rules, legality/errata, gameplay taxonomy |
| [SDLC](sdlc.md) | Mandatory workflow: Plan → PRD → Issues → Spec → Implement |
| [Version Baseline](agents/version-baseline.md) | Exact dependency versions (Effect 3.21.2, RR 7.15.1, etc.) |
| [Domain Language](agents/domain.md) | Agent-facing domain glossary |
| [Triage Labels](agents/triage-labels.md) | GitHub issue label taxonomy |
| [Issue Tracker](agents/issue-tracker.md) | Agent workflow for issue management |

---

## 🎯 Open Issues (GitHub)

| # | Title | Labels |
|---|-------|--------|
| [#2](https://github.com/cdierkens/pokedojo/issues/2) | PRD: Launch Phase 1 - Opening the Dojo | `ready-for-agent` |
| [#12](https://github.com/cdierkens/pokedojo/issues/12) | PRD: Deck Health Auditor (Powered by Basil Logic) | `ready-for-agent` |
| [#65](https://github.com/cdierkens/pokedojo/issues/65) | PRD: Dojo Dispatch — Weekly Newsletter | `enhancement` |
| [#98](https://github.com/cdierkens/pokedojo/issues/98) | feat(types): Game event taxonomy for extraction | `enhancement` |

---

## 🚀 What's Next — Launch Blockers

The core product (Archive + Scenario Player + Toolbelt) is **built**. The gap is operational:

### Launch-Critical (Must Do)

1. **Deploy the real web app** — Cloud Run is serving a "hello" placeholder. Wire the Docker build + deploy in CI.
2. **Wire Gyms Index to Firestore** — Replace hardcoded mock data with real scenario queries so users can discover training content.
3. **Generate & approve initial scenarios** — Run the decision-trainer pipeline on VOD transcripts, review with `pnpm promote`, seed production.
4. **SEO & meta tags** — Open Graph, Twitter cards, structured data for glossary/articles pages.
5. **Analytics** — Basic tracking (Plausible or GA4) to measure launch impact.

### Launch-Nice-to-Have

6. **Newsletter email delivery** — Edition viewer exists; wire Loops.so campaign sends.
7. **Scraping schedule** — Set up local cron or GCE VM for the 4 browser-based sources.
8. **Content gap fill** — More articles, glossary entries, and academy content.

### Post-Launch

9. **Auth + subscription** — User accounts, progress persistence, paywall.
10. **Card Search tool** — Second toolbelt feature.
11. **More scenarios** — Scale the decision-trainer pipeline to cover more VODs/matchups.

---

## 🏷️ Terminology (Canonical)

> Use these terms consistently across all docs. Retired/alternate terms in parentheses.

| Term | Meaning |
|------|---------|
| **The Oracle** | Data ingestion engine (`apps/ingest`) _(was: "The Compiler")_ |
| **The Lab** | Training web app (`apps/web`) _(was: "The Debugger")_ |
| **The Depot** | E-commerce fulfillment _(was: "The Package Manager")_ |
| **The Archive** | Free content tier (glossary, articles, newsletter) |
| **The Dojo** | Paid interactive tier (Decision Trainer, tools) |
| **Jump Start** | Onboarding path using interactive Scenarios |
| **Gym** | A learning module within The Lab |
| **Decision Trainer** | Interactive board-state simulation (XState) |
| **Master Kits** | Curated 60-card competitive decks |
| **Scenario** | A single board-state puzzle the player solves |
| **Transformer** | An LLM pipeline that enriches raw data |

---

## 📝 Maintenance

This index is the **authoritative navigation layer**. When you:
- Add a new spec → add a row to the Technical Specs table
- Change feature status → update the Feature Status section
- Add a new package → update the Repository Map
- Create a new PRD/issue → add to Open Issues

The goal: anyone (human or AI) should be able to understand the full project from this page alone.
