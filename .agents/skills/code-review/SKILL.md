---
name: code-review
description: Use when implementation is complete and before opening a PR or merging to main. Grounded review of code, Effect patterns, and Pokémon TCG domain correctness. Standard lenses + conditional deep-dive lenses (break-it, real-data, ticket-trace, domain-correctness, skill-authoring). Self-authored work is handed to a fresh sub-agent for the verdict.
---

# Code Review

## When to Use

- After completing all implementation tasks, before opening a PR or merging.
- When stuck and want a fresh perspective on the code.

## Step 0 — Set AUTHORSHIP (before anything else)

**Did this session write the code under review?**

- `self` — you produced any part of the diff in this session, or you cannot tell.
- `other` — the diff came from someone else and you have not edited it.

**Fail closed to `self`.** Uncertainty resolves to `self`, because the failure it guards
against is invisible: an author quietly agreeing with their own choices reads exactly
like a clean review.

When `AUTHORSHIP=self`, you lose the right to filter, rank, or write the final verdict —
see "Hand off the verdict" below. The lenses still run; the *judgement* is not yours.

## Step 1 — Get the diff

```bash
git diff main...HEAD --stat
git diff main...HEAD
```

## Step 2 — Load references

- `docs/agents/domain-grounding.md` — card facts, game rules, errata, gameplay taxonomy
- `agent-patterns/reading-data.md` — which Effect service reads what, and the anti-patterns

## Step 3 — Run the lenses

Two lens groups:

- **Standard lenses (always fire):** spec, code-quality, testing. Inline below.
- **Conditional lenses (fire per detection table):** domain-correctness, break-it,
  real-data, ticket-trace. Each lives in `lenses/<name>.md` — load its file and follow
  its prompt when the table fires it.

**Detection table** — inspect the diff and fire each conditional lens when its signature
matches. When ambiguous, fail closed and fire the lens.

| Lens | Fire when the diff touches… |
|---|---|
| `domain-correctness` | card names/effects, the card search/classifier, deck checker/auditor, scenario player, kata content, glossary, legality, or the gameplay taxonomy |
| `break-it` | a `S.Literal`/schema discriminator, a validator (`isSourceAllowedForVerb`, `Set.has` on a literal union), a `Data.TaggedError` variant, `catchTags`, `Layer`/`Context.Tag` requirements, a `where(...)` filter, or a switch/enum |
| `real-data` | a Firestore/BigQuery doc shape, a new enum/literal value with existing rows, a collection/field rename, or a migration of `cards`/`card_functions`/other read-model docs |
| `ticket-trace` | a linked GitHub ticket (`#N` in PR body/commit) or any `docs/specs` / `docs/superpowers/plans` file on the branch |
| `skill-authoring` | `.agents/skills/**`, `agent-patterns/**`, `docs/agents/**`, `AGENTS.md`, `CONTEXT.md`, or `CONTEXT-MAP.md` |

Skip a lens for docs-only, pure-rename, and test-only diffs unless its row still matches.

### Standard lens 1 — Spec compliance

- [ ] Every acceptance criterion is met
- [ ] No spec requirement skipped or partially implemented
- [ ] Edge cases from the spec handled
- [ ] Error types match the spec

### Standard lens 2 — Code quality (Effect + React Router)

- [ ] Effect patterns correct (no `try/catch`, no bare promises, `Effect.gen` pipelines)
- [ ] Explicit error types — no `unknown` in Effect signatures
- [ ] Services via `Context.Tag` + `Layer` (no global singletons)
- [ ] `@effect/schema` validation at every external boundary (no type assertions)
- [ ] No dead code or commented-out code
- [ ] Functions focused (single responsibility); naming clear
- [ ] Push filtering/sorting/pagination into Firestore `.where()`/`.limit()` when the set can grow
- [ ] Flag N+1 reads (`await`/`get` inside loops) unless the loop is tiny and intentionally serial

### Standard lens 3 — Testing

- [ ] Every public function/service method has tests
- [ ] Happy path AND error paths tested
- [ ] Edge cases covered (empty input, null, large data)
- [ ] Tests isolated (no shared mutable state)
- [ ] Tests verify behavior, not implementation details

## Step 4 — Synthesize and report (or hand off)

Collect findings from all firing lenses. Then:

- **Deduplicate** — same issue found by multiple lenses → merge.
- **Rank** — 🔴 Critical (bugs, unverified domain facts, security, data loss) > 🟡 Important
  (missing error handling, untested paths, stale domain claim) > 🟢 Minor (naming, style).
- **Filter noise** — drop style nits and subjective preferences.

### Hand off the verdict (`AUTHORSHIP=self` only)

When you wrote the code, deciding which of your own findings are real is the one
judgement you cannot make. Do not write the final report yourself. Instead:

1. Collect **every** finding, unfiltered — no ranking, no softening, no dropping a finding
   because you know why you wrote it that way. If you believe a finding is wrong, keep it
   and attach `Author disputes: <reason>`.
2. Dispatch a fresh sub-agent to produce the verdict:

```
task(subagent_type="general", prompt="""
  You are reviewing a diff the requesting agent wrote itself.
  Inspect the code at <absolute path to the repo root>.
  Read docs/agents/domain-grounding.md and agent-patterns/reading-data.md first.
  Assess each finding below independently — applicability, diagnosis, fix, severity.
  Do not defer to the author's reasoning; they have a stake in the outcome.
  Return a prioritized action plan (Critical / Important / Minor) as the final verdict.

  Findings (verbatim, including any "Author disputes" notes):
  <all findings>
""")
```

3. **The sub-agent's action plan is your deliverable.** Present it as the review outcome,
   with the count of findings you disputed. You may append your own view clearly labelled
   as the author's — you may not replace, reorder, or re-severity theirs.

### Report (`AUTHORSHIP=other` only)

```
## Review Summary

### Critical (must fix)
- [file:line] issue + fix

### Important (should fix)
- [file:line] issue + fix

### Minor (nice to have)
- [file:line] issue

### Strengths
- what was done well
```

If no issues: "✅ Code looks good. No actionable findings."

## Effect-Specific Checks (grounded)

- [ ] No `console.*` — `Effect.log*`
- [ ] No `try/catch/throw` — Effect error channel
- [ ] No `new Promise()` / `Promise.all()` — `Effect.tryPromise` / `Effect.all`
- [ ] Schema validation via `@effect/schema`, never Zod, never `as`
- [ ] Services via Tags + Layers
- [ ] Data reads via the correct `@pokedojo/db` service — never `new BigQuery()` in an app path
      (see `agent-patterns/reading-data.md`)

## Pre-PR Verification

After review fixes are applied:

```bash
pnpm lint
pnpm typecheck
pnpm test
```

All must pass. Then proceed to open the PR.
