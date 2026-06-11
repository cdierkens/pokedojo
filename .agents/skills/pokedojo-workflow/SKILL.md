---
name: pokedojo-workflow
description: Use when starting development work, picking up a ticket, making a fix, or deciding what to do next.
---

# PokeDojo Development Lifecycle

Orchestrator skill for the PokeDojo monorepo. Routes to sub-skills — does not
repeat their content.

## Non-Negotiable Rules

| Rule | Violation |
|------|-----------|
| Load `effect-preflight` before writing any `.ts` file | ❌ Coding without loading patterns |
| Define errors first (TaggedError classes) | ❌ Logic before failure modes |
| Schema-first for any new data shape | ❌ UI before schema exists |
| TDD — failing test before implementation code | ❌ Code not driven by a test |
| Version lock — only versions from `docs/agents/version-baseline.md` | ❌ Newer APIs |
| Conventional commits — `type(scope): description` | ❌ Generic messages |
| Zero type assertions — no `as`, no `<Type>value` | ❌ ESLint enforces |
| `pnpm lint && pnpm typecheck && pnpm test` before PR | ❌ Pushing without verification |

---

## On Invocation: Create Persistent Todos

```sql
INSERT INTO todos (id, title, description, status) VALUES
  ('wf-brainstorm', 'Brainstorming scope and design', 'Invoke brainstorming skill. Reference CONTEXT.md + docs/adr/. Skip ONLY if trivial fix or user says "skip brainstorm".', 'pending'),
  ('wf-spec', 'Writing technical spec', 'Define @effect/schema shapes, Data.TaggedError classes, Context.Tag interfaces, Layer plan. Reference agent-patterns/. Output: types BEFORE implementation.', 'pending'),
  ('wf-branch', 'Creating feature branch', 'Invoke using-worktrees skill. Branch from main: feat/<desc> or fix/<desc>. Run pnpm install.', 'pending'),
  ('wf-baseline', 'Verifying baseline passes', 'Run pnpm lint && pnpm typecheck && pnpm test on clean branch. Pre-existing failure? Note it, proceed.', 'pending'),
  ('wf-plan', 'Writing implementation plan', 'Invoke writing-plans skill. Break spec into 2-5 min tasks with exact file paths, full code, verification steps.', 'pending'),
  ('wf-preflight', 'Loading Effect preflight', 'Load effect-preflight skill. Walk through 9 steps. Confirm which patterns apply.', 'pending'),
  ('wf-implement', 'TDD implementation', 'Invoke test-driven-development skill. RED → GREEN → REFACTOR per task. Commit after each green.', 'pending'),
  ('wf-verify', 'Full verification', 'pnpm lint && pnpm typecheck && pnpm test — ALL must pass.', 'pending'),
  ('wf-qa', 'QA verification gate', 'Run domain-appropriate verification and capture output. Pipeline: pnpm ingest-newsletter:dry or similar --dry-run. UI: run Playwright or describe manual QA. Infra: show plan output. Save evidence for PR body.', 'pending'),
  ('wf-review', 'Code review', 'Invoke code-review skill. Then invoke finishing-branch.', 'pending'),
  ('wf-finish', 'Opening PR and finishing', 'Push, open PR with verification evidence in ## Verification section. CI will block merge if section is empty.', 'pending');

INSERT INTO todo_deps (todo_id, depends_on) VALUES
  ('wf-spec', 'wf-brainstorm'),
  ('wf-branch', 'wf-spec'),
  ('wf-baseline', 'wf-branch'),
  ('wf-plan', 'wf-baseline'),
  ('wf-preflight', 'wf-plan'),
  ('wf-implement', 'wf-preflight'),
  ('wf-verify', 'wf-implement'),
  ('wf-qa', 'wf-verify'),
  ('wf-review', 'wf-qa'),
  ('wf-finish', 'wf-review');
```

**Skip brainstorm + spec (trivial fix / user opt-out):**
```sql
UPDATE todos SET status = 'done' WHERE id IN ('wf-brainstorm', 'wf-spec');
```

**Query what's next:**
```sql
SELECT t.* FROM todos t WHERE t.status = 'pending'
AND NOT EXISTS (
  SELECT 1 FROM todo_deps td JOIN todos dep ON td.depends_on = dep.id
  WHERE td.todo_id = t.id AND dep.status != 'done'
) LIMIT 1;
```

---

## Phase → Skill Routing

| Phase | Skill to invoke | PokeDojo additions |
|-------|----------------|-------------------|
| Brainstorm | `brainstorming` | Reference `CONTEXT.md`, `docs/adr/` |
| Spec | *(inline — see below)* | Effect types/interfaces before code |
| Branch | `using-worktrees` | Branch from `main` |
| Plan | `writing-plans` | — |
| Preflight | `effect-preflight` | — |
| Implement | `test-driven-development` | Commit after each GREEN |
| Review | `code-review` → `finishing-branch` | Effect self-check (see below) |

### Technical Spec (PokeDojo-specific gate)

Must produce before implementation:
- `@effect/schema` definitions for new data shapes
- `Data.TaggedError` classes for every failure mode
- Service interfaces (`Context.Tag` + `Layer` providers)
- Layer composition plan (test vs live)
- File locations for each new module

### Effect Self-Check (at review time)

- [ ] All TaggedError types from spec are used (no `unknown` errors)
- [ ] Schema validation at every external boundary
- [ ] Services injected via Layers (no global singletons)
- [ ] Tests cover happy path AND error paths
- [ ] No `as` assertions, no `console.*`, no `try/catch`

### QA Verification Gate (after verify, before PR)

**Non-negotiable:** Before opening a PR, you MUST run domain-appropriate verification
and capture the output. This evidence goes in the PR body's `## Verification` section.
CI will block merge if the section is empty or placeholder-only.

| Domain | Verification command | What to capture |
|--------|---------------------|-----------------|
| Ingest pipeline | `pnpm --filter ingest ingest-newsletter:dry` | Item counts by source, sample items |
| Curate pipeline | `pnpm --filter ingest curate-newsletter --dry-run` | Item read count, edition preview |
| Web UI | `pnpm --filter web test:e2e` or manual QA | Playwright results or described flow |
| Infrastructure | `pulumi preview` | Resource diff output |
| Pure logic | Unit test output showing coverage | Test names + pass count |

**Capture format:**
```markdown
## Verification

Ran `pnpm --filter ingest ingest-newsletter:dry`:

\```
[timestamp] Starting ingest run: abc-123 [DRY RUN]
[timestamp] Collected 47 items from adapters
[timestamp] --- DRY RUN SUMMARY ---
[timestamp]   reddit: 12 items
[timestamp]   youtube: 8 items
...
\```
```

**If no dry-run exists for your domain:** describe the manual steps you took and what
you observed. "I started the dev server, navigated to /route, confirmed X renders."

---

## Operational Tasks (non-development)

Not every task is a feature. For operations and triage:

| Intent | Action |
|--------|--------|
| Check pipeline health | `pnpm ops status` (load `ingest-operations` skill) |
| Diagnose failures | `pnpm ops status --json` then load `reading-cloud-logs` |
| Clear stuck runs | Load `clearing-stuck-runs` skill |
| Query Firestore | Load `reading-firestore-data` skill |
| Query BigQuery | Load `querying-bigquery` skill |
| Run a local script | Load `running-local-scripts` skill FIRST |
| Write any `.ts` file | Load `effect-preflight` skill FIRST |

**Key rule:** Prefer existing package commands over writing scripts. Search `package.json` scripts and `scripts/commands/` before creating anything new.

---

## Self-Improvement Trigger

If you fail 2+ times on the same objective:

1. **STOP** attempting workarounds
2. **Search** for existing scripts/commands that do what you need (`grep`, package.json scripts, `scripts/commands/`)
3. **Read** a nearby existing file that does something similar — copy its patterns
4. If nothing exists, **propose ONE durable fix** to the owner:
   - A new ops CLI command? (best — removes all invention)
   - A package.json script alias? (good — discoverable)
   - A skill update? (good — better routing)
   - A new agent-pattern doc? (last resort — passive)
5. **Get approval** before creating throwaway scripts

---

## Monorepo Structure

| Package | Purpose | Side Effects? |
|---------|---------|---------------|
| `apps/web` | React Router v7 app (SSR, Cloud Run) | Yes |
| `apps/ingest` | Data pipeline (Effect + Node.js) | Yes |
| `packages/logic` | Pure business logic | **NO** |
| `packages/db` | Firestore queries + seed data | Yes |
| `packages/types` | Effect Schemas + shared types | No |
| `packages/ui` | React + Tailwind components | No |
| `packages/config` | ESLint, Tailwind, TS config | No |
| `packages/ingest-framework` | Adapter framework for ingest | Yes |
| `infra` | Pulumi infrastructure (GCP) | N/A |

## Reference

| Resource | Location |
|----------|----------|
| Domain language | `CONTEXT.md` |
| Architecture decisions | `docs/adr/` |
| Version baseline | `docs/agents/version-baseline.md` |
| Effect patterns (project) | `agent-patterns/effect-core.md`, `effect-schema.md`, `effect-layers.md` |
| Effect patterns (extended) | `vendor/effect-patterns/content/published/patterns/` (304 patterns, full MDX) |
| Effect pattern search | `pnpm ep search "keyword"` → `pnpm ep show <id> --json` |
| React Router patterns | `agent-patterns/react-router-routes.md`, `react-router-forms.md`, `react-router-data-loading.md` |
| Effect + React Router | `agent-patterns/effect-react-router-integration.md` |
| XState scenarios | `agent-patterns/xstate-scenarios.md` |
