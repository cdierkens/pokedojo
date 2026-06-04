---
name: improve-architecture
description: Find deepening opportunities in the codebase — shallow modules, leaking seams, missing depth. Produces a visual HTML report. Use when user says "improve architecture", "find refactoring opportunities", "architecture review", or periodically every few days.
---

# Improve Architecture

Surface architectural friction and propose **deepening opportunities** — places
where modules can be consolidated so more behavior sits behind a smaller interface.

## When to Use

- Periodically (every few days of active development)
- After a large feature lands and you suspect entropy accumulated
- When the user says "architecture review", "find refactoring opportunities"
- When `diagnose` reveals a bug caused by architectural friction

## Process

### 1. Orient

Read the project context before exploring code:

- `CONTEXT.md` — domain vocabulary
- `agent-patterns/architecture.md` — package boundaries and data flow
- `agent-patterns/effect-layers.md` — Effect service patterns
- `docs/adr/` — settled decisions (don't re-litigate these)

### 2. Explore

Walk the codebase organically. Use explore agents for breadth. Note where you
experience friction:

- Where does understanding one concept require bouncing between many small modules?
- Where are modules **shallow** — interface nearly as complex as the implementation?
- Where have pure functions been extracted just for testability, but real bugs hide in how they're called?
- Where do tightly-coupled modules leak across their seams?
- Which parts are untested or hard to test through their current interface?

Apply the **deletion test**: imagine deleting the module. If complexity vanishes,
it was a pass-through. If complexity reappears across N callers, it was earning
its keep.

### 3. Present candidates as HTML report

Write a self-contained HTML file to `$TMPDIR` (fall back to `/tmp`). Open it
for the user (`open <path>` on macOS). See [HTML-REPORT.md](./HTML-REPORT.md)
for the full scaffold and diagram patterns.

Each candidate card includes:
- Files involved
- Problem (one sentence)
- Solution (one sentence)
- Before/after diagram (Mermaid or hand-built)
- Recommendation strength: `Strong`, `Worth exploring`, or `Speculative`

End with a **Top recommendation** section.

**Do NOT propose interfaces yet.** Ask: "Which of these would you like to explore?"

### 4. Grilling loop

Once the user picks a candidate, explore the design tree:
- What sits behind the seam?
- What tests survive?
- What dependencies does the deepened module take?

Side effects happen inline:
- **New concept not in CONTEXT.md?** Add the term immediately.
- **Rejection with a load-bearing reason?** Offer an ADR (same 3-criteria gate
  from [ADR-FORMAT.md](../brainstorming/ADR-FORMAT.md)).
- **Want to explore interface alternatives?** See [INTERFACE-DESIGN.md](./INTERFACE-DESIGN.md).

### 5. Handoff

Once design is resolved, hand off to `brainstorming` (if more grilling needed)
or `writing-plans` (if ready to implement).
