---
name: pokedojo-workflow
description: Use when starting any development work, picking up a ticket, making a fix, or when asked "what should I do next?". This is the mandatory development lifecycle for this repo.
---

# PokeDojo Development Lifecycle

Full development lifecycle for the PokeDojo monorepo. Orchestrates these skills:

- **brainstorming** — design exploration (hard gate: no code until approved)
- **writing-plans** — break spec into 2-5 min tasks with full code
- **effect-preflight** — 9-step Effect pattern checklist
- **test-driven-development** — RED-GREEN-REFACTOR enforcement
- **code-review** — 3-lens review before PR
- **finishing-branch** — verify + PR/merge/discard

Each skill is self-contained. This workflow orchestrates WHEN to invoke each one.

## Non-Negotiable Rules

| Rule | Violation |
|------|-----------|
| **Load effect-preflight** before writing any `.ts` file | ❌ Writing code without loading patterns |
| **Define errors first** (TaggedError classes) | ❌ Writing logic before defining failure modes |
| **Schema-first** for any new data shape | ❌ Writing UI before the schema exists |
| **TDD** — failing test before implementation code | ❌ Writing code that isn't driven by a test |
| **Version lock** — use only versions from baseline | ❌ Using APIs from newer versions |
| **Conventional commits** — `type(scope): description` | ❌ Generic messages like "wip" or "fix" |
| **Zero type assertions** — no `as`, no `<Type>value` | ❌ Any assertion (ESLint enforces) |
| Run `pnpm lint && pnpm typecheck && pnpm test` before PR | ❌ Pushing without verification |

---

## On Invocation: Create Persistent Todos

**MANDATORY.** Insert these immediately so they survive context drift:

```sql
INSERT INTO todos (id, title, description, status) VALUES
  ('wf-brainstorm', 'Brainstorming scope and design', 'Invoke "brainstorming" skill. Define what we''re building and why. Explore alternatives. Ask clarifying questions. Also reference CONTEXT.md for domain language and docs/adr/ for past decisions. Skip ONLY if trivial fix or user says "skip brainstorm".', 'pending'),
  ('wf-spec', 'Writing technical spec', 'PokeDojo-specific gate: define @effect/schema shapes, Data.TaggedError classes, Context.Tag service interfaces, Layer composition plan. Reference agent-patterns/ docs. Output: types and interfaces defined BEFORE implementation.', 'pending'),
  ('wf-branch', 'Creating feature branch', 'Invoke "using-worktrees" skill for isolation. Branch from main: feat/<description> or fix/<description>. Run pnpm install.', 'pending'),
  ('wf-baseline', 'Verifying baseline passes', 'Run pnpm lint && pnpm typecheck && pnpm test on clean branch BEFORE any changes. If failing, it''s pre-existing — note it and proceed.', 'pending'),
  ('wf-plan', 'Writing implementation plan', 'Invoke "writing-plans" skill. Break the spec into bite-sized tasks (2-5 min each). Each task: exact file paths, complete code, verification step. No placeholders.', 'pending'),
  ('wf-preflight', 'Loading Effect preflight patterns', 'Load "effect-preflight" skill. Walk through the 9 steps. Confirm which patterns apply to this task. This prevents writing code that immediately violates lint rules.', 'pending'),
  ('wf-implement', 'TDD implementation', 'Invoke "test-driven-development" skill. For each task: RED → GREEN → REFACTOR. Commit after each green with conventional commit message.', 'pending'),
  ('wf-verify', 'Full verification', 'Run pnpm lint && pnpm typecheck && pnpm test — ALL must pass. Fix any issues before proceeding.', 'pending'),
  ('wf-review', 'Requesting code review', 'Invoke "code-review" skill. 3-lens check: spec compliance, code quality, testing. Also self-check: all TaggedError types used? Schema validation at boundaries? Tests cover error paths?', 'pending'),
  ('wf-pr', 'Opening PR', 'Push branch. Open PR with conventional commit title and Summary/Changes/Testing template. Link to issue if applicable.', 'pending'),
  ('wf-finish', 'Finishing branch', 'Invoke "finishing-branch" skill. Verify tests, present options (PR/merge/keep/discard), clean up.', 'pending');

INSERT INTO todo_deps (todo_id, depends_on) VALUES
  ('wf-spec', 'wf-brainstorm'),
  ('wf-branch', 'wf-spec'),
  ('wf-baseline', 'wf-branch'),
  ('wf-plan', 'wf-baseline'),
  ('wf-preflight', 'wf-plan'),
  ('wf-implement', 'wf-preflight'),
  ('wf-verify', 'wf-implement'),
  ('wf-review', 'wf-verify'),
  ('wf-pr', 'wf-review'),
  ('wf-finish', 'wf-pr');
```

**Update status as you work:**
```sql
UPDATE todos SET status = 'in_progress' WHERE id = 'wf-brainstorm';
-- ... then when done:
UPDATE todos SET status = 'done' WHERE id = 'wf-brainstorm';
```

**Query what's next:**
```sql
SELECT t.* FROM todos t
WHERE t.status = 'pending'
AND NOT EXISTS (
    SELECT 1 FROM todo_deps td
    JOIN todos dep ON td.depends_on = dep.id
    WHERE td.todo_id = t.id AND dep.status != 'done'
) LIMIT 1;
```

---

## Phase Details

### 1. Brainstorm (`wf-brainstorm`)

**Skill:** `brainstorming`

**PokeDojo additions:**
- Reference `CONTEXT.md` for domain language (Gym, Jump Start, The Oracle, etc.)
- Check `docs/adr/` for relevant architectural decisions
- Consider: Does this need a new package? New Effect service? New schema?
- Consider: Which packages are affected? (see monorepo table below)

**Skip conditions:**
- Trivial fix (typo, version bump, dep update)
- User explicitly says "skip brainstorm"

```sql
-- If skipping brainstorm + spec:
UPDATE todos SET status = 'done', description = 'Skipped — trivial fix / user opt-out' WHERE id IN ('wf-brainstorm', 'wf-spec');
```

### 2. Technical Spec (`wf-spec`)

**PokeDojo-specific gate** — no superpowers equivalent. This is where Effect
patterns get defined BEFORE any code is written.

Must produce:
- [ ] `@effect/schema` definitions for any new data shapes
- [ ] `Data.TaggedError` classes for every failure mode
- [ ] Service interfaces (`Context.Tag` + expected `Layer` providers)
- [ ] Layer composition plan (what provides what, test vs live)
- [ ] File locations for each new module

Reference docs:
- `agent-patterns/effect-core.md` — constructors, gen, error handling
- `agent-patterns/effect-schema.md` — validation, branded types
- `agent-patterns/effect-layers.md` — DI, testing with mock layers
- `docs/agents/version-baseline.md` — exact versions to target

**Skip conditions:**
- User provides existing spec
- Trivial fix where the "spec" is obvious

### 3. Feature Branch (`wf-branch`)

**Skill:** `using-worktrees`

Creates an isolated worktree with proper branch naming, runs `pnpm install`,
and verifies baseline. If worktrees aren't appropriate (already isolated, user
declines), works in place with a new branch:

```bash
git checkout -b feat/<short-description> main
pnpm install
```

### 4. Baseline Verification (`wf-baseline`)

```bash
pnpm lint && pnpm typecheck && pnpm test
```

- If passes → mark done, proceed
- If fails → note the pre-existing failure, proceed anyway (not your bug)

### 5. Implementation Plan (`wf-plan`)

**Skill:** `writing-plans`

Each task in the plan must specify:
- Exact file path(s) to create/modify
- Complete code (no placeholders, no "implement logic here")
- What the test should assert (behavior, not implementation)
- How to verify (`pnpm test` or specific filter command)

### 6. Effect Preflight (`wf-preflight`)

**Skill:** `effect-preflight`

The 9 steps:
1. Identify Effect boundary
2. Verify import style
3. Error handling patterns (banned → correct table)
4. Logging patterns (no console)
5. Config access (no process.env in logic)
6. Schema validation (no type assertions)
7. Service dependencies (use Layers)
8. Define errors BEFORE logic
9. Final self-check

### 7. TDD Implementation (`wf-implement`)

**Skill:** `test-driven-development`

For EACH sub-task:
1. **RED** — Write failing test → `pnpm test` (fails)
2. **GREEN** — Minimal code → `pnpm test` (passes)
3. **REFACTOR** — Clean up → `pnpm test` (still passes)
4. **COMMIT** — `git commit -m "feat(scope): what"`

**Between tasks:** Run `pnpm lint && pnpm typecheck` to catch drift.

### 8. Full Verification (`wf-verify`)

```bash
pnpm lint && pnpm typecheck && pnpm test
```

All three MUST pass. Fix any failures before proceeding.

### 9. Code Review (`wf-review`)

**Skill:** `code-review`

**PokeDojo self-check additions:**
- [ ] All TaggedError types from spec are used (no `unknown` errors)
- [ ] Schema validation at every external boundary
- [ ] Services injected via Layers (no global singletons)
- [ ] Tests cover happy path AND error paths
- [ ] No `as` assertions, no `console.*`, no `try/catch`
- [ ] Conventional commits with clear scope

### 10. Open PR (`wf-pr`)

```bash
git push origin <branch>
gh pr create --base main --title "feat(scope): description" --body "..."
```

PR body template:
```markdown
## Summary
[Brief description]

## Changes
- [Key changes]

## Testing
- [What tests were added/modified]
- [Manual verification done]
```

### 11. Finish (`wf-finish`)

**Skill:** `finishing-branch`

- Close related GitHub issues
- Update docs if behavior changed
- Clean up branch

---

## Monorepo Structure

| Package | Purpose | Side Effects? |
|---------|---------|---------------|
| `apps/web` | React Router v7 app (SSR, Cloud Run) | Yes (loaders/actions) |
| `apps/ingest` | Data pipeline (Effect + Node.js) | Yes (HTTP, Firestore) |
| `packages/logic` | Pure business logic | **NO** |
| `packages/db` | Firestore queries + seed data | Yes (Effect services) |
| `packages/types` | Effect Schemas + shared types | No |
| `packages/ui` | React + Tailwind components | No |
| `packages/config` | ESLint, Tailwind, TS config | No |
| `packages/ingest-framework` | Adapter framework for ingest | Yes (Effect services) |
| `infra` | Pulumi infrastructure (GCP) | N/A |

## Reference

| Resource | Location |
|----------|----------|
| Domain language | `CONTEXT.md` |
| Architecture decisions | `docs/adr/` |
| Version baseline | `docs/agents/version-baseline.md` |
| Effect core patterns | `agent-patterns/effect-core.md` |
| Effect schema patterns | `agent-patterns/effect-schema.md` |
| Effect layer patterns | `agent-patterns/effect-layers.md` |
| Effect + React Router | `agent-patterns/effect-react-router-integration.md` |
| React Router routes | `agent-patterns/react-router-routes.md` |
| React Router forms | `agent-patterns/react-router-forms.md` |
| React Router data loading | `agent-patterns/react-router-data-loading.md` |
| XState scenarios | `agent-patterns/xstate-scenarios.md` |
| Effect preflight | `.agents/skills/effect-preflight/SKILL.md` |

## Triage Labels

| Label | Meaning |
|-------|---------|
| `needs-triage` | Maintainer needs to evaluate |
| `needs-info` | Waiting on reporter |
| `ready-for-agent` | Fully specified, AFK-ready |
| `ready-for-human` | Needs human implementation |
| `wontfix` | Will not be actioned |
