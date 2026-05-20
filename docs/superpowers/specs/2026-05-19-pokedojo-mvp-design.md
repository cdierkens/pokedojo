# Design: PokeDojo MVP — The Archive + The Dojo

**Date:** 2026-05-19
**Status:** Draft — Awaiting Review
**Author:** AI Assistant + Chris Dierkens

---

## 1. Vision

PokeDojo is the "Josh Comeau for Pokemon TCG" — an interactive learning platform that makes competitive Pokemon TCG strategy accessible, engaging, and trackable. The content gap is clear: existing content is either for kids or assumes expert knowledge. Nothing in the middle teaches you *how to think* about the game.

The MVP consists of two tiers:
- **The Archive (Free):** Content-driven acquisition engine — articles, glossary, newsletter, explainers. SEO-optimized, publicly accessible.
- **The Dojo (Paid):** Interactive training — Decision Trainer, Deck Analyzer, Pro Play Predictor, curated learning modules with progress tracking. Behind a $5/month subscription.

User journey: `Search/Referral → Free Article → Email Capture → Newsletter → Dojo Feature Teaser → Subscribe → Interactive Training`

---

## 2. Product Architecture

### 2.1 Free Tier — "The Archive"

- **Glossary:** Searchable, weighted by term frequency from real competitive data. Definitions enriched with real quotes from VODs, pro guides, and tournament commentary.
- **Articles:** Explainer content (Road to Regionals, League vs Cup, Prereleases, "What is IDing?", etc.). MDX-based, SEO-optimized.
- **Newsletter:** "Week in Pokemon TCG" — auto-compiled from trending topics, upcoming tournaments, recurring Reddit questions. Human-reviewed before send.
- **Card Synergy Breakdowns (Read-Only):** Study top deck cards and how they synergize. Free to read, interactive version is paid.
- **Basic Decklists:** Curated decklists with commentary.

### 2.2 Paid Tier — "The Dojo" ($5/month)

- **Decision Trainer:** Interactive scenarios from real matches. Pause → choose → feedback. Multiple-choice with explanations.
- **Deck Analyzer:** Paste decklist → full analysis (sequencing tips, weakness audit, meta comparison). Free tier gets basic stats only.
- **Pro Play Predictor:** Study card text, guess the next pro move from real match data.
- **Learning Modules (Gyms):** Step-by-step curated courses with progress tracking, achievements, and completion certificates.
- **Interactive Card Synergy Explorer:** Interactive version of the free breakdowns — explore, filter, simulate.
- **User Profile:** Progress tracking, bookmarks, scenario history, achievements.

### 2.3 Conversion Points

1. Article ends → "Practice this in the Decision Trainer" → subscribe
2. Glossary term → "See this in action" → interactive scenario → subscribe
3. Newsletter → "Scenario of the Week" → free sample → full library → subscribe
4. Deck Analyzer → basic stats free → full analysis → subscribe

---

## 3. Data Pipeline Architecture

### 3.1 Sources (Ingested Once)

- **VOD Transcripts:** Play Pokemon YouTube channel — top match commentary with auto-captures. LLM extracts turns, terminology, and key decisions.
- **Reddit Scraper:** Top posts, recurring questions, sentiment tracking. Identifies content gaps and common confusion points.
- **Official Announcements:** Pokemon.com, TCG Live updates, tournament announcements.
- **Tournament Data:** Upcoming events, results, circuit point standings, top decks.
- **Pro Guides:** Tutorial text, decklists, strategy breakdowns from pro players.

### 3.2 Processing (Normalized Intermediate Format)

- **Term Extraction:** Identify TCG concepts, slang, strategies from all sources.
- **Frequency Index:** Weighted term popularity across all sources. Powers glossary search ranking.
- **Topic Clustering:** Group related terms, identify content gaps, suggest article topics.
- **Newsletter Compiler:** Auto-assemble: trending topics + upcoming events + top Reddit questions.
- **Scenario Extraction:** Extract real match moments from VOD transcripts for Decision Trainer.

### 3.3 Outputs (Multi-Publish)

| Source Data | Glossary | Articles | Newsletter | Search Index | Scenarios |
|---|---|---|---|---|---|
| VOD Transcripts | Term definitions + quotes | Article topic suggestions | Tournament highlights | Weighted results | Decision points |
| Reddit Posts | Slang mappings | "What is X?" explainers | Recurring questions | Context snippets | — |
| Official Announcements | Rule updates | Event explainers | Upcoming events | — | — |
| Tournament Data | Meta-relevant terms | Deck breakdowns | Results summary | — | Match scenarios |
| Pro Guides | Strategy terms | Deep-dive articles | Pro insights | — | Pro play scenarios |

**Key Design Principle:** Each source is ingested once, processed into a normalized intermediate format, then published to multiple outputs. New outputs can be added without changing ingestion.

### 3.4 LLM Cost Constraint

Vertex AI proved expensive (~$100 for 2 days of SDLC work). For MVP:
- Phase 1: Start with rule-based extraction (regex, keyword matching, frequency counting). Defer LLM-heavy processing.
- Phase 2: Evaluate cheaper hosted LLM options (OpenAI API with careful token budgeting, or open-source models on Cloud Run).
- Phase 3: Full LLM pipeline once revenue justifies cost.

---

## 4. Technical Architecture

### 4.1 Monorepo Structure

| Package | Purpose |
|---|---|
| `apps/web` | Remix app (Archive + Dojo UI, SSR for SEO) |
| `apps/ingest` | Data pipelines (Effect + Node.js, scheduled via Cloud Scheduler) |
| `packages/db` | Drizzle ORM schema (Cloud SQL PostgreSQL) |
| `packages/logic` | Pure processing (term extraction, frequency, clustering) |
| `packages/types` | Shared type definitions |
| `packages/ui` | React + Tailwind components |
| `packages/config` | Shared configuration (Tailwind, etc.) |

### 4.2 Database (Cloud SQL PostgreSQL)

| Table | Purpose |
|---|---|
| `glossary_terms` | term, definition, frequency, source_refs, examples, weight |
| `articles` | MDX content, SEO metadata, publish status, slug |
| `scenarios` | match data, decision points, correct answers, explanations, gym_id |
| `gyms` | learning module metadata, order, difficulty |
| `users` | auth, subscription status, email, created_at |
| `user_progress` | completed_scenarios, achievements, bookmarks, streak |
| `newsletter_issues` | compiled content, send_status, sent_at |
| `ingestion_sources` | source metadata, last_run, status, config |
| `term_frequency` | term, source_type, count, last_seen, weight |

### 4.3 Infrastructure

- **Google Cloud Run** — Web app (apps/web)
- **Cloud Scheduler + Cloud Run** — Ingest pipelines (apps/ingest)
- **Cloud SQL (PostgreSQL)** — Primary database (replaces Firestore)
- **Stripe or Lemon Squeezy** — Subscriptions
- **Loops.so or equivalent** — Newsletter distribution
- **Firestore** — Legacy, ETL to Cloud SQL, then decommission

### 4.4 Firestore Migration

Firestore was always intended as temporary. ETL plan:
1. Export existing Firestore data (glossary, concepts, users)
2. Transform to Cloud SQL schema
3. Import to Cloud SQL
4. Verify data integrity
5. Switch app to Cloud SQL
6. Decommission Firestore

---

## 5. Phased Timeline

### Phase 1: The Archive + Data Foundation (Weeks 1-3)

**Goals:**
- Public-facing content site (SEO-optimized)
- Automated data ingestion pipeline
- Glossary with weighted search
- Newsletter signup + auto-compilation
- 5-7 launch articles

**Deliverables:**
- Landing page with value prop
- Glossary page with search/filter (seeded from existing `core-concepts.md` + ingested data)
- Article system (MDX)
- Newsletter signup (email capture → Loops.so)
- Ingest pipelines: VOD transcripts, Reddit, official announcements, tournament data, pro guides
- Processing layer: term extraction, frequency index, topic clustering, newsletter compiler
- Cloud SQL setup + Firestore ETL

**Success Metrics:**
- Site indexed by Google, appearing in search results for TCG terms
- 50+ email captures in first month
- Glossary has 50+ terms with frequency weights

### Phase 2: The Dojo (Weeks 4-8)

**Goals:**
- User authentication
- Decision Trainer v1 (5-10 scenarios)
- Progress tracking
- Subscription paywall
- Deck Analyzer v1

**Deliverables:**
- Google Cloud Identity auth
- Decision Trainer: multiple-choice scenarios from real matches
- User progress tracking (completed scenarios, achievements)
- Subscription integration (Stripe/Lemon Squeezy)
- Paywall gates on interactive features
- Deck Analyzer: paste decklist → analysis (free: basic stats, paid: full analysis)
- 2-3 Gyms with curated learning paths

**Success Metrics:**
- 10% of email subscribers convert to paid
- Users complete 3+ scenarios per session on average

### Phase 3: Growth (Weeks 9-12)

**Goals:**
- Expand content library
- Pro Play Predictor
- Interactive card synergy explorer
- Social sharing, referral mechanics
- Optimize conversion funnel

**Deliverables:**
- "Scenario of the Week" in newsletter (free sample)
- Pro Play Predictor: study card text → guess the play
- Interactive card synergy explorer (paid)
- Social sharing (share scenario results, achievements)
- Referral mechanics (invite friends → free month)
- Conversion funnel optimization (A/B test paywall placement, teaser content)

**Success Metrics:**
- 100+ paid subscribers
- 20% month-over-month content library growth
- 15% email-to-paid conversion rate

---

## 6. Risks & Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| LLM costs too high for VOD processing | High | Start rule-based, defer LLM, evaluate cheaper models |
| Content creation bottleneck | Medium | Data pipeline auto-generates topics, human curates |
| Low free-to-paid conversion | High | Strong teaser content, free samples, clear value prop |
| Cloud SQL migration complexity | Medium | ETL plan, test with subset first, rollback plan |
| SEO takes too long to drive traffic | Medium | Newsletter + Reddit + social for initial traffic |
| Competitor copies format | Low | First-mover advantage, data moat (frequency index), community |

---

## 7. Open Questions

1. **LLM Provider:** Which hosted LLM offers the best cost/quality ratio for VOD transcript processing? Need to evaluate OpenAI, Anthropic, Groq, open-source on Cloud Run.
2. **Newsletter Platform:** Loops.so vs Resend vs custom? Need to compare pricing and integration complexity.
3. **Subscription Platform:** Stripe vs Lemon Squeezy? Lemon Squeezy handles tax compliance but takes higher cut.
4. **Content Review Workflow:** Auto-compiled newsletter needs human review before send. What's the review/approval flow?
5. **YouTube API Quotas:** VOD transcript ingestion may hit API limits. Need to plan batching and caching.

---

## 8. Non-Goals (Explicitly Out of Scope for MVP)

- E-commerce / Master Kit fulfillment (Phase 4+)
- Full TCG Live battle log parser (Phase 3+)
- Mobile app (web-first)
- Community forums / social features (Phase 3+ is sharing only)
- Multi-language support (English only for MVP)
- Real-time multiplayer / live training
