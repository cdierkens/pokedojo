---
name: brainstorming
description: Use before any new feature, design, or significant change that has multiple implementation paths or unanswered questions.
---

# Brainstorming

## Core Rule

**No design questions before an evidence-backed audit.**

The first user-facing response after invocation MUST be an audit summary
with concrete code/doc evidence — NOT a question.

## Hard Gate

**NO implementation code until this skill produces an approved design.**

Write code before approval? DELETE IT. Come back here.

## When to Skip

Only skip if user explicitly says "skip brainstorm" OR task is truly trivial
(typo, version bump, dep update with no behavioral change).

---

## Phase 1 — Evidence-Backed Audit (mandatory first move)

Before asking the user anything, inspect the relevant code and docs.
Use explore agents for broad/unfamiliar areas; use direct file reads for
narrow scope. Scale the audit to the task — don't over-audit a tiny change.

### Check Agent Patterns First

**MANDATORY:** Before diving into code, read any relevant `agent-patterns/*.md`
docs that cover the area you're working in. These document architecture,
data flow, service dependencies, and integration points that are NOT obvious
from reading individual source files.

```bash
ls agent-patterns/
```

Read the ones relevant to your task. If you're working on the ingest pipeline,
read `ingest-pipeline.md`. If you're working on Effect services, read
`effect-layers.md`. If none exist for your area, note it — you may need to
write one after the brainstorm resolves.

### Open with findings, not questions. Present:

- What exists now (implementation patterns, with file references)
- Current invariants and constraints
- Contradictions or inconsistencies between code/docs/assumptions
- Unresolved decision branches you've identified
- Trade-offs you've already identified (with your recommended direction)
- Your initial read of the likely design pressure

**Identify trade-offs proactively.** Don't wait for the user to surface them.
If you see two viable approaches during audit, name them both, explain the
tension, and state which you'd recommend and why. This gives the user
something concrete to react to.

**If you cannot cite concrete files/patterns, keep auditing.**

A summary that merely lists files you read is NOT an audit.
Synthesis is required: explain what the code tells you, what's
inconsistent, and what decisions remain open.

---

## Phase 2 — Collaborative Stress Test

This is NOT a questionnaire. It's a rubber-duck session between
knowledgeable colleagues. You bring codebase context; the user brings
domain intent. Together you resolve the decision tree.

### Question Format

Every question must carry its own reasoning. The user decides based on
what you present — they should never need to ask "why?" after reading.

**Required structure (all 4 parts, in order):**

1. **Observation:** "I see X in `file.ts`…"
2. **Tension:** "That conflicts with / leaves open Y…"
3. **Trade-off:** For EACH option, explain what it does, what it costs,
   and what failure mode it addresses. Not just labels — consequences.
4. **Recommendation:** "I'd go with A because [specific reason grounded
   in this codebase]." State what risk you accept by not choosing B.

**Then** present choices via `ask_user`. Choices are short labels the
user picks AFTER reading your reasoning — not a substitute for it.
Never stuff reasoning into choice label strings.

**Minimum bar:** If a colleague handed you just the choice labels with
no context, could they make an informed decision? If no, your question
body is too thin. Rewrite it.

ONE question per message. Most important/blocking question first.

### When to Push Back

Challenge the user's answer when it:
- Conflicts with what the code actually does
- Leaves an edge case unresolved
- Assumes migration/data behavior without evidence
- Closes a decision branch prematurely

**Do not challenge for sport.** If the answer survives the stress test,
say why it's sound and move on. One meaningful test per branch is enough
unless the answer exposes new uncertainty.

### Challenge Against the Glossary

When the user uses a term that conflicts with `CONTEXT.md`, call it out:
"Your glossary defines 'scenario' as X, but you seem to mean Y — which?"

### Cross-Reference With Code

When the user states how something works, verify. If code contradicts,
surface it: "Your code does X, but you just said Y — which is right?"

### Bad Questions (don't ask)

- Ones answerable from the code (answer them yourself in the audit)
- Implementation details (save for the plan)
- Generic/project-agnostic questions that ignore what you already found

---

## Phase 3 — Crystallize

Decisions persist to the codebase as they resolve — not at the end.

### Update CONTEXT.md Inline

**Mandatory.** When a term resolves during the session, update `CONTEXT.md`
immediately. Don't batch. Don't defer. Each term update is a side effect of
the grilling session, not a post-hoc cleanup task.

See [CONTEXT-FORMAT.md](./CONTEXT-FORMAT.md) for the exact format and rules
about what belongs vs. what doesn't.

Key rules:
- Glossary only — no implementation details, no architecture diagrams
- One or two sentences per term. Define what it IS.
- `_Avoid_:` lists competing synonyms so agents don't drift
- Remove dead terms when concepts are deprecated

### Offer ADRs Sparingly

Only when ALL THREE are true:
1. **Hard to reverse** — meaningful cost to change later
2. **Surprising without context** — future reader will wonder why
3. **Real trade-off** — genuine alternatives existed

See [ADR-FORMAT.md](./ADR-FORMAT.md) for the template and examples.

ADRs can be a single paragraph. The value is recording *that* a decision was
made and *why*. Don't ceremony-pad them.

### Propose Approaches

Present 2-3 viable approaches with trade-offs:

```
## Approach A: [Name]
- How: ...
- Pros: ...
- Cons: ...
```

Do NOT propose approaches while key unknowns remain unresolved.

### Write Spec + Get Approval

Save approved design to session files or `docs/specs/`. Self-review:
- Every interface has error types?
- No "TODO" or "TBD" remaining?
- Scope creep contained?

Ask: "Ready to move to planning?"

---

## Anti-Patterns

| Temptation | Reality |
|-----------|---------|
| "Too simple to audit" | Even simple features have surrounding context |
| Listing files without synthesis | An audit explains what the code MEANS |
| Asking questions before showing findings | HARD GATE VIOLATION — audit first |
| Flat questionnaire without code references | Anchor every question in evidence |
| Accepting answers without stress-testing | Challenge when conflicts/gaps exist |
| Challenging every answer combatively | Push back only when warranted |
| Proposing approaches before branches resolve | Premature — keep iterating |
| Writing spec without explicit consent | Summarize decisions, confirm, then write |
| "User seems impatient" | 5 grounded questions save hours of rework |
| Over-auditing a trivial change | Scale audit to task complexity |
| Choices without reasoning | Every option needs trade-offs and a recommendation |
| Reasoning crammed into choice labels | Question body carries the argument; labels are handles |
| "The user can figure out the trade-offs" | YOU have the codebase context — surface it explicitly |

## Handoff

After spec approval, invoke `writing-plans` to break design into tasks.
