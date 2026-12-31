# PokeDojo — Project Index

> **Start here.** This is the single source of truth for navigating the PokeDojo project.
> Last updated: 2026-12-25

---

## 🧭 Quick Orientation

PokeDojo is an interactive training platform for competitive Pokémon TCG. It teaches strategy through algorithmic instruction — "the Josh Comeau for Pokémon TCG."

**Product surfaces (see [CONTEXT.md](../CONTEXT.md)):**
- **The Academy (Free):** Build, Learn, and Play guides plus the Glossary
- **The Dispatch (Free):** Articles and the Dojo Dispatch newsletter archive
- **The Toolbelt (Free):** Deck Check, Deck Identity Radar (flag-gated), Workshop, Card Search
- **The Dojo (Paid, future):** Interactive training — Techniques, Katas, Belts, Gyms

**Three engines power it:**
| Engine | Package | Purpose |
|--------|---------|---------|
| **The Oracle** | `apps/ingest` | LLM-powered data pipeline — scraping, transformation, scenario generation |
| **The Lab** | `apps/web` | React Router v8 SSR app — training UI, glossary, articles |
| **The Depot** | _(future)_ | Direct-to-consumer deck fulfillment |

---

## 📂 Repository Map

| Path | What It Is |
|------|-----------|
| [`CONTEXT.md`](../CONTEXT.md) | Vision, domain language, tech stack |
| [`CONTEXT-MAP.md`](../CONTEXT-MAP.md) | Package → responsibility matrix |
| [`AGENTS.md`](../AGENTS.md) | AI agent instructions and constraints |
| `apps/web` | React Router v8 SSR app (Cloud Run) |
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
| Landing Page / Brand | 🟢 Built | Refreshed around live Toolbelt, Academy, and Dispatch surfaces with Dojo Dispatch newsletter signup. [Public homepage refresh](specs/2026-12-19-public-homepage-refresh.md). [PRD: Launch Phase 1](https://github.com/cdierkens/pokedojo/issues/2) |
| Glossary (47 curated, searchable) | 🟢 Built | [Glossary Cleanup](specs/2026-12-25-glossary-cleanup.md) + [PRD: Launch Phase 1](https://github.com/cdierkens/pokedojo/issues/2) |
| Articles (15 MDX files, full rendering) | 🟢 Built | — |
| Academy (25 chapters across Build, Learn, Play) | 🟢 Built | — |
| Newsletter (Dojo Dispatch archive + signup/unsubscribe) | 🟢 Built | Published-only chronological archive grouped by month and year with featured latest issue and previous/next navigation, homepage signup, `/newsletter/unsubscribe` flow, and `pnpm ops newsletter` list/publish/backfill-published/send/resolve lifecycle. The scheduled Thursday newsletter run sends a Draft Ready approval email through MailerSend when a curated draft is saved. [PRD: Dojo Dispatch](https://github.com/cdierkens/pokedojo/issues/65) + [Public homepage refresh](specs/2026-12-19-public-homepage-refresh.md) + [Newsletter publishing and archive](specs/2026-12-20-newsletter-publishing-and-archive.md) + [Newsletter Draft Ready notification](specs/2026-12-23-newsletter-approval-notification.md) |
| Newsletter signup (Firestore) | 🟢 Built | Homepage Dojo Dispatch signup writes to the existing Firestore `waitlist` collection; `pnpm ops newsletter send` sends with signed per-recipient unsubscribe links; publish/backfill/resolve manage website publication and delivery state; scheduled drafts send a Draft Ready approval email to the configured operator address. [Public homepage refresh](specs/2026-12-19-public-homepage-refresh.md) + [Newsletter publishing and archive](specs/2026-12-20-newsletter-publishing-and-archive.md) + [Newsletter Draft Ready notification](specs/2026-12-23-newsletter-approval-notification.md) |
| Deck Check (TCGdex legality validation) | 🟢 Built | [PRD: Deck Health Auditor](https://github.com/cdierkens/pokedojo/issues/12) |
| Scenario Player (interactive, XState) | 🟢 Built | [Play Like a Pro v2](specs/play-like-a-pro-v2.md) |
| Gyms Index (listing/progression) | 🟡 Partial | Hardcoded mock data — needs real Firestore query |
| Card Search (Toolbelt) | 🟢 Built | [Card Function Search](specs/2026-08-18-card-function-search.md) + [repair](specs/2026-08-22-card-function-search-repair.md) |
| Deck Workshop (local-first decks, printing-aware Standard builder, game logs, matchup dossier) | 🟢 Built | [Deck Workshop](specs/2026-07-06-deck-workshop.md) + [Deck Builder](specs/2026-12-23-deck-builder.md) + [Deck Builder Search](specs/2026-12-25-deck-builder-search-review-2.md) + [Deck Builder Layout](specs/2026-12-25-deck-builder-layout.md) |
| Deck Identity Radar (Deck Audit) | 🟡 Built, flag off in production | [Deck Identity Radar](specs/deck-identity-radar.md) |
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
| Glossary Refiner (LLM) | 🟡 Built, manual | Firestore glossary enrichment; legacy extract/generate/merge removed. [Glossary Cleanup](specs/2026-12-25-glossary-cleanup.md) |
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
| CI/CD (PR checks, main checks and conditional deploy, scheduled drift) | 🟢 Built | `.github/workflows/ci.yml`, `main.yml`, `scheduled-checks.yml` |
| Seed Pipeline (dev data) | 🟢 Built | [Seed Pipeline](superpowers/plans/2026-05-21-seed-pipeline.md) |
| E2E Tests in CI | 🟢 Built | Playwright workshop and content projects run in the `e2e-test` job; passed on CI run `50730640030` |

### ⚠️ Known Risks

| Risk | Impact | Mitigation |
|------|--------|------------|
| Browser scraping blocked on Cloud Run | 4/10 sources (PokéBeach, Pokemon.com, Twitter, Reddit) cannot auto-collect | Run manually on local schedule; consider GCE VM or Cloud Build for scraping |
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
| [Public Homepage Refresh](specs/2026-12-19-public-homepage-refresh.md) | 2026-12-19 | Implemented | Lab |
| [Newsletter Publishing and Archive](specs/2026-12-20-newsletter-publishing-and-archive.md) | 2026-12-20 | Implemented | Lab |
| [Decklist Digit Set Codes](specs/2026-12-20-decklist-digit-set-codes.md) | 2026-12-20 | Implemented | Lab |
| [Site Identity Assets](specs/2026-12-20-site-identity-assets.md) | 2026-12-20 | Implemented | Lab |
| [Newsletter After Source Scrapes](specs/2026-12-21-newsletter-after-source-scrapes.md) | 2026-12-21 | Implemented | Oracle |
| [Newsletter Source Mix Enforcement](specs/2026-12-21-newsletter-source-mix.md) | 2026-12-21 | Implemented | Oracle |
| [Newsletter Draft Ready Notification](specs/2026-12-23-newsletter-approval-notification.md) | 2026-12-23 | Implemented | Oracle |
| [Deck Workshop Tracker Article Visuals](specs/2026-12-23-workshop-tracker-article-visuals.md) | 2026-12-23 | Implemented | Lab |
| [Deck Workshop Tracker Article Mobile Screenshots](specs/2026-12-23-workshop-article-mobile-shots.md) | 2026-12-23 | Implemented | Lab |
| [Printing-aware Deck Builder](specs/2026-12-23-deck-builder.md) | 2026-12-23 | Implemented | Lab |
| [Streamline Deck Builder Search](specs/2026-12-25-deck-builder-search-review-2.md) | 2026-12-25 | Implemented | Lab |
| [Deck Builder Layout](specs/2026-12-25-deck-builder-layout.md) | 2026-12-25 | Implemented | Lab |
| [Glossary Cleanup](specs/2026-12-25-glossary-cleanup.md) | 2026-12-25 | Active | Lab |
| [Release notes for user-facing changes](specs/2026-12-29-release-notes.md) | 2026-12-29 | Active | Lab |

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
| [Version Baseline](agents/version-baseline.md) | Exact dependency versions (Effect 3.21.2, RR 8.3.1, etc.) |
| [Domain Language](agents/domain.md) | Agent-facing domain glossary |
| [Triage Labels](agents/triage-labels.md) | GitHub issue label taxonomy |
| [Issue Tracker](agents/issue-tracker.md) | Tracker contract, labels, and ticket rules |
| [Tracker Notes](agents/tracker-notes.md) | PokeDojo project board, blocking edges, and wayfinding workflow |
| [Release Contract](agents/release.md) | Release tag flow, environments, rollback and follow-up window |

---

## 🎯 Open Issues (GitHub)

Open work is tracked on GitHub and the Pokedojo project board (project 4). Selected open issues as of 2026-12-21:

| # | Title | Labels |
|---|-------|--------|
| [#12](https://github.com/cdierkens/pokedojo/issues/12) | PRD: Deck Health Auditor (Powered by Basil Logic) | — |
| [#110](https://github.com/cdierkens/pokedojo/issues/110) | Navigation restructure: simplify to ~5 top-level items with paid content highlighted | `priority:P2`, `area:web` |
| [#113](https://github.com/cdierkens/pokedojo/issues/113) | Internal cross-linking system: contextual links between content | `priority:P2`, `area:web` |
| [#440](https://github.com/cdierkens/pokedojo/issues/440) | feat(deck-audit): map card functions onto the consistency-setup axis | `enhancement`, `area:web` |

Full list: [github.com/cdierkens/pokedojo/issues](https://github.com/cdierkens/pokedojo/issues)

---

## 🚀 What's Next — Launch Blockers

The core product (Academy + Articles + Newsletter + Toolbelt) is **built**. The gap is operational follow-through:

### Launch-Critical (Must Do)

1. **Wire Gyms Index to Firestore** — Replace hardcoded mock data with real scenario queries so users can discover training content.
2. **Generate & approve initial scenarios** — Run the decision-trainer pipeline on VOD transcripts, review with `pnpm promote`, seed production.
3. **Analytics** — Basic tracking (Plausible or GA4) to measure launch impact.

### Launch-Nice-to-Have

4. **Newsletter email delivery** — Published-only chronological archive, homepage signup, signed per-recipient unsubscribe links, and `pnpm ops newsletter` publishing/sending/resolve lifecycle are built; MailerSend bulk send runs through the ops CLI, with `scripts/send-newsletter.mts` kept as a dry-run compatibility wrapper. Automated scheduling is still nice-to-have.
5. **Scraping schedule** — Set up local cron or GCE VM for the 4 browser-based sources.
6. **Content gap fill** — More articles, glossary entries, and academy content.

### Post-Launch

7. **Subscription / paywall** — Auth and accounts are built; subscription is planned.
8. **More scenarios** — Scale the decision-trainer pipeline to cover more VODs/matchups.

---

## 🏷️ Terminology (Canonical)

> Use these terms consistently across all docs. Retired/alternate terms in parentheses.

| Term | Meaning |
|------|---------|
| **The Oracle** | Data ingestion engine (`apps/ingest`) _(was: "The Compiler")_ |
| **The Lab** | Training web app (`apps/web`) _(was: "The Debugger")_ |
| **The Depot** | E-commerce fulfillment _(was: "The Package Manager")_ |
| **The Academy** | Free educational content: Build, Learn, Play guides + Glossary |
| **The Dispatch** | Timely content: Articles + Dojo Dispatch newsletter archive |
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
