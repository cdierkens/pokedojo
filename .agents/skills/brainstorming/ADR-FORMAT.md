# ADR Format

ADRs live in `docs/adr/` and use sequential numbering: `NNNN-slug.md`
(e.g., `0004-firestore-over-postgres.md`).

Create the `docs/adr/` directory lazily — only when the first ADR is needed.

## Template

```md
# {Short title of the decision}

{1-3 sentences: what's the context, what did we decide, and why.}
```

That's it. An ADR can be a single paragraph. The value is in recording *that*
a decision was made and *why* — not in filling out sections.

## Optional Sections

Only include these when they add genuine value. Most ADRs won't need them.

- **Status** (`proposed | accepted | deprecated | superseded by NNNN`) — useful
  when decisions are revisited
- **Considered Options** — only when the rejected alternatives are worth
  remembering (prevents someone re-suggesting the same thing in 6 months)
- **Consequences** — only when non-obvious downstream effects need to be
  called out

## Numbering

Scan `docs/adr/` for the highest existing number and increment by one.
Use zero-padded 4-digit numbers: `0001`, `0002`, etc.

## When to Offer an ADR

All three of these MUST be true:

1. **Hard to reverse** — the cost of changing your mind later is meaningful
2. **Surprising without context** — a future reader will wonder "why did they
   do it this way?"
3. **The result of a real trade-off** — there were genuine alternatives and you
   picked one for specific reasons

If any of the three is missing, skip the ADR.

### What Qualifies

- **Architectural shape.** "We use Source→BQ→Transform→Firestore, not direct
  API-to-Firestore."
- **Technology choices that carry lock-in.** Database, message bus, auth
  provider. Not every library — just the ones that would take a quarter to swap.
- **Boundary and scope decisions.** "Card data is owned by the ingest pipeline;
  apps/web never calls TCGdex directly."
- **Deliberate deviations from the obvious path.** "We use Effect-TS instead
  of plain async/await because X." Anything where a reader would assume the
  opposite.
- **Constraints not visible in the code.** "TCGdex has inconsistent set ID
  padding across eras — we normalize at ingest time."
- **Rejected alternatives when the rejection is non-obvious.** If you
  considered Zod and picked Effect Schema for subtle reasons, record it.

### What Does NOT Qualify

- Easy to reverse decisions (just reverse them)
- Self-evident choices (nobody will wonder why)
- Implementation details better captured in code comments
- Decisions already documented in `agent-patterns/` docs
