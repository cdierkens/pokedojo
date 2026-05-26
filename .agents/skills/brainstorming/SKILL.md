---
name: brainstorming
description: Use before any new feature, design, or significant change. Explores the design space through questioning until every decision is resolved. Hard gate — NO implementation until design is approved.
---

# Brainstorming

## Hard Gate

**NO implementation code until this skill produces an approved design.**

If you catch yourself writing production code before design approval: STOP. Delete it. Come back here.

"Too simple to need a design" is almost always wrong. Even a 20-line feature benefits from 2-3 questions that surface hidden assumptions.

## When to Skip

Only skip if the user explicitly says "skip brainstorm" OR the task is truly trivial (typo fix, version bump, dependency update with no behavioral change).

## The Process

### 1. Explore Context

Before asking questions:
- Read relevant code, docs, and existing patterns
- Understand what already exists
- Identify constraints and conventions

### 2. Ask Questions — One at a Time

**Rules:**
- ONE question per message
- Prefer multiple-choice (faster for the user)
- Ask the most important/blocking question first
- Each question should resolve a design branch

**Good questions surface:**
- Hidden assumptions ("Does X need to handle Y case?")
- Scope boundaries ("Should this also cover Z?")
- Trade-offs ("Fast-but-brittle vs. slower-but-robust?")
- Integration points ("How does this interact with existing W?")

**Bad questions:**
- Ones you can answer by reading the code
- Implementation details (save for the plan)
- Vague "what do you think?" without options

### 3. Propose Approaches

After enough questions are resolved, propose 2-3 approaches:

```
## Approach A: [Name]
- How it works: ...
- Pros: ...
- Cons: ...
- Effort: ...

## Approach B: [Name]
- How it works: ...
- Pros: ...
- Cons: ...
- Effort: ...
```

Apply YAGNI ruthlessly — cut anything that isn't needed for the immediate goal.

### 4. Present Design in Sections

Once an approach is chosen, present the design in digestible sections:
- Data model / types
- Key interfaces
- Flow / sequence
- Error cases
- What's explicitly OUT of scope

Get approval on each section before moving to the next.

### 5. Write Spec Document

Save the approved design to the session files folder or `docs/specs/`:

```markdown
# [Feature Name] — Technical Spec

## Problem
## Approach
## Data Model
## Interfaces
## Error Handling
## Out of Scope
## Open Questions (resolved)
```

### 6. Self-Review the Spec

Before asking the user to approve:
- Does every interface have error types defined?
- Are there any "TODO" or "TBD" items remaining?
- Does the design follow Effect-TS patterns (services, layers, explicit errors)?
- Is scope creep contained?

### 7. Get User Approval

Present the spec summary and ask: "Ready to move to planning?"

## Anti-Patterns

| Temptation | Reality |
|-----------|---------|
| "This is too simple for design" | Even simple features have edge cases |
| "I'll figure it out as I code" | That's how you get 3 rewrites |
| "The user seems impatient" | 5 good questions save hours of rework |
| "I already know the best approach" | Present options anyway — user has context you don't |
| Asking 5 questions in one message | Overwhelming. One at a time. |

## Handoff

After spec approval, invoke `writing-plans` to break the design into implementation tasks.
