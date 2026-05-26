---
name: brainstorming
description: Use before any new feature, design, or significant change that has multiple implementation paths or unanswered questions.
---

# Brainstorming

## Hard Gate

**NO implementation code until this skill produces an approved design.**

Write code before approval? DELETE IT. Come back here.

## When to Skip

Only skip if user explicitly says "skip brainstorm" OR task is truly trivial
(typo, version bump, dep update with no behavioral change).

## The Process

### 1. Explore Context First

Before asking anything:
- Read relevant code, docs, existing patterns
- Read `CONTEXT.md` for domain language
- Check `docs/adr/` for prior architectural decisions
- If a question can be answered from the codebase, don't ask — just answer it

### 2. Grill — One Question at a Time

Interview relentlessly. Walk each branch of the design tree, resolving
dependencies between decisions one-by-one.

**Rules:**
- ONE question per message
- **Provide your recommended answer** with each question
- Prefer multiple-choice (faster for the user)
- Most important/blocking question first
- Each question should resolve a design branch

**What to grill on:**
- Hidden assumptions ("Does X need to handle Y case?")
- Scope boundaries ("Should this also cover Z?")
- Trade-offs ("Fast-but-brittle vs. slower-but-robust?")
- Integration points ("How does this interact with W?")
- **Concrete scenarios** — invent edge cases that probe boundaries

**Challenge against the glossary:**
When the user uses a term that conflicts with `CONTEXT.md`, call it out:
"Your glossary defines 'scenario' as X, but you seem to mean Y — which is it?"

**Cross-reference with code:**
When the user states how something works, verify against the code. If you find
a contradiction, surface it: "Your code does X, but you just said Y — which
is right?"

**Bad questions (don't ask):**
- Ones answerable from the code
- Implementation details (save for the plan)
- Vague "what do you think?" without your recommendation

### 3. Update CONTEXT.md Inline

When a term is resolved during grilling, update `CONTEXT.md` immediately.
Don't batch — capture as decisions crystallize.

Format:
```md
**Term Name**:
One or two sentence definition of what it IS.
_Avoid_: alternate-name, confusing-synonym
```

Create `CONTEXT.md` lazily if it doesn't exist yet.

### 4. Offer ADRs Sparingly

Only create an ADR when ALL THREE are true:
1. **Hard to reverse** — meaningful cost to change later
2. **Surprising without context** — future reader will wonder why
3. **Real trade-off** — genuine alternatives existed

If any is missing, skip the ADR. Most decisions don't need one.

ADR format: `docs/adr/NNNN-slug.md` — can be a single paragraph.

### 5. Propose Approaches

After enough branches are resolved, propose 2-3 approaches:

```
## Approach A: [Name]
- How: ...
- Pros: ...
- Cons: ...

## Approach B: [Name]
- How: ...
- Pros: ...
- Cons: ...
```

Apply YAGNI ruthlessly.

### 6. Present Design in Sections

Once approach is chosen, present in digestible sections:
- Data model / types
- Key interfaces
- Flow / sequence
- Error cases
- What's explicitly OUT of scope

Get approval on each section before the next.

### 7. Write Spec + Get Approval

Save approved design to session files or `docs/specs/`. Self-review:
- Every interface has error types?
- No "TODO" or "TBD" remaining?
- Follows Effect-TS patterns (services, layers, explicit errors)?
- Scope creep contained?

Then ask: "Ready to move to planning?"

## Anti-Patterns

| Temptation | Reality |
|-----------|---------|
| "Too simple for design" | Even simple features have edge cases |
| "I'll figure it out as I code" | That's how you get 3 rewrites |
| "User seems impatient" | 5 good questions save hours of rework |
| "I know the best approach" | Present options — user has context you don't |
| Asking 5 questions at once | Overwhelming. One at a time. |
| Listing questions without recommendations | Lead the discovery — provide your best answer |
| Batch updating CONTEXT.md at end | Update inline as terms resolve |

## Handoff

After spec approval, invoke `writing-plans` to break design into tasks.
