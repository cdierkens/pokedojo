---
name: pokedojo-workflow
description: Use when starting new features, following the SDLC, or needing workflow guidance for this repo
---

# PokeDojo Workflow

Enforces the PokeDojo SDLC and provides workflow guidance for this repo.

## When to activate

- Starting any new feature or bug fix
- The user asks "what should I do next?" or "how do I work on this?"
- An agent needs to understand the repo's development process
- Creating issues, PRDs, or specs

## SDLC: The Five-Phase Flow

All development MUST follow this sequence. Never skip phases.

### 1. Plan
**Goal:** Define the objective and explore the solution space.
- Interactive chat to define scope and direction
- Output: Shared understanding of the "What" and "Why"

### 2. PRD
**Goal:** Document the high-level "Source of Truth" for the feature.
- Use `to-prd` skill to create requirements document
- Content: Vision, user stories, functional/non-functional requirements, success metrics
- Exit Criteria: PRD published to GitHub Issues and approved

### 3. Issues
**Goal:** Decompose the PRD into independently-grabbable technical tasks.
- Use `to-issues` skill to create vertical slice tickets
- Process: Create "Tracer Bullet" vertical slices
- Exit Criteria: GitHub issues labeled and ready for triage

### 4. Spec
**Goal:** Define the "Deep Module" interfaces and implementation details.
- Use `grill-with-docs` skill to define interfaces and types
- Select a `ready-for-agent` issue
- Draft the technical spec (interfaces, schemas, state machines)
- Grill the spec against existing ADRs and domain language
- Exit Criteria: Finalized technical specification approved by user

### 5. Implement
**Goal:** Execute the spec using high-fidelity engineering practices.
- Use `tdd` skill for red-green-refactor
- RED: Write behavioral test for public interface
- GREEN: Write minimal code to pass the test
- REFACTOR: Optimize without changing behavior
- Exit Criteria: Code committed, tests passing, issue closed

## Issue Tracker

- **Platform:** GitHub Issues
- **Repository:** `cdierkens/pokedojo`
- **CLI:** `gh` (authenticated via `gh auth login`)
- **See:** `docs/agents/issue-tracker.md`

## Triage Labels

| Label | Meaning |
|-------|---------|
| `needs-triage` | Maintainer needs to evaluate |
| `needs-info` | Waiting on reporter |
| `ready-for-agent` | Fully specified, AFK-ready |
| `ready-for-human` | Needs human implementation |
| `wontfix` | Will not be actioned |

**See:** `docs/agents/triage-labels.md`

## Domain Docs

- **Context:** Multi-context repo (see `CONTEXT-MAP.md`)
- **Main Context:** `CONTEXT.md` — PokeDojo domain language
- **ADRs:** `docs/adr/` — Architectural decisions
- **SDLC:** `docs/sdlc.md` — Detailed execution rules
- **Version Baseline:** `docs/agents/version-baseline.md` — Exact dependency versions

**See:** `docs/agents/domain.md`

## Monorepo Structure

| Package | Purpose |
|---------|---------|
| `apps/web` | Remix application (SSR, Google Cloud Run) |
| `apps/ingest` | Data pipeline (Effect + Node.js) |
| `packages/logic` | Pure business logic (NO side effects) |
| `packages/db` | Database schema and queries (Drizzle ORM) |
| `packages/types` | Shared type definitions |
| `packages/ui` | Shared UI components (React + Tailwind) |
| `packages/config` | Shared configuration (Tailwind, etc.) |
| `infra` | Pulumi infrastructure (GCP) |

## Strategic Mandates

- **Schema-First:** Always define the schema/DB table in the Spec phase before writing UI code
- **Behavior-First Testing:** Focus on testing "What" the system does, not "How" it works
- **Traceability:** Every commit must be traceable back to an Issue, which is traceable to a PRD
- **Version Lock:** All code MUST target versions in `docs/agents/version-baseline.md`

## Agent Skills

| Skill | Purpose |
|-------|---------|
| `to-prd` | Create PRD from conversation context |
| `to-issues` | Break plan into vertical slice issues |
| `grill-with-docs` | Spec definition against domain docs |
| `tdd` | Red-green-refactor implementation |
| `remix-v3-patterns` | Remix v3 conventions |
| `effect-remix-integration` | Effect + Remix wiring |
| `xstate-scenarios` | XState patterns for simulator |
| `diagnose` | Debug bugs and performance regressions |
