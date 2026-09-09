---
name: improve-architecture
description: Find deepening opportunities in the codebase — shallow modules, leaking seams, missing depth. Produces a visual HTML report. Use when user says "improve architecture", "find refactoring opportunities", "architecture review", or periodically every few days.
---

# Improve Architecture

Surface architectural friction and propose **deepening opportunities** — places
where modules can be consolidated so more behavior sits behind a smaller interface.

This skill is built on the shared design vocabulary in `codebase-design` — call
the Skill tool with "codebase-design" for the glossary (**module**, **interface**,
**depth**, **seam**, **adapter**, **leverage**, **locality**) and its principles
(the deletion test, "the interface is the test surface", "one adapter = hypothetical
seam, two = real"). Use those terms exactly — don't drift into "component,"
"service," "API," or "boundary." Then read [POKEDOJO-LENS.md](./POKEDOJO-LENS.md)
for how those terms map onto this repo's packages, Effect Tags/Layers, and constraints.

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

### 2. Scope, then explore

**Scope before you scan: YAGNI.** Deepening a module only pays off by making
future changes to it easier, so weight the parts of the codebase that have
recently changed.

- If the user named a direction (a module, subsystem, or pain point), take it
  and skip straight to exploring.
- Otherwise, walk back through `git log --oneline` to find hot spots — files
  and areas that keep coming up. Let those paths pull your attention first. If
  changes are scattered with no clear hot spot, widen the net to the whole repo.

Then walk the codebase organically. Use explore agents for breadth. Note where
you experience friction:

- Where does understanding one concept require bouncing between many small modules?
- Where are modules **shallow** — interface nearly as complex as the implementation?
- Where have pure functions been extracted just for testability, but real bugs hide in how they're called?
- Where do tightly-coupled modules leak across their seams?
- Which parts are untested or hard to test through their current interface?
- Is the same concept (an ID, slug, or shape) parsed/formatted independently
  in more than one place, with adapters or backfill jobs reconciling the
  drift? See [POKEDOJO-LENS.md](./POKEDOJO-LENS.md)'s Identity & Representation
  Seam — this is a real finding even when every individual function looks deep.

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

**ADR conflicts:** if a candidate contradicts an existing ADR, only surface it
when the friction is real enough to warrant reopening that ADR — don't list
every theoretical refactor an ADR forbids. Mark it clearly with a warning
callout on the card (e.g. _"contradicts ADR-0007, but worth reopening because…"_).

End with a **Top recommendation** section.

**Do NOT propose interfaces yet.** Ask: "Which of these would you like to explore?"

### 4. Grilling loop

Once the user picks a candidate, call the Skill tool with "grilling" to walk
the decision tree with them:
- What sits behind the seam?
- What tests survive?
- What dependencies does the deepened module take?

Side effects happen inline as decisions crystallize — call the Skill tool with
"domain-modeling" to keep the domain model current:
- **New concept not in CONTEXT.md?** Add the term immediately.
- **Rejection with a load-bearing reason?** Offer an ADR, framed as: _"Want me
  to record this as an ADR so future architecture reviews don't re-suggest
  it?"_ Only offer when a future explorer would actually need the reason to
  avoid re-suggesting the same thing (same 3-criteria gate from
  [ADR-FORMAT.md](../brainstorming/ADR-FORMAT.md)) — skip ephemeral or
  self-evident reasons.
- **Want to explore interface alternatives?** Call the Skill tool with
  "codebase-design" and use its [DESIGN-IT-TWICE.md](../codebase-design/DESIGN-IT-TWICE.md)
  parallel sub-agent pattern.

### 5. Handoff

Once design is resolved, hand off to `brainstorming` (if more grilling needed)
or `writing-plans` (if ready to implement).
