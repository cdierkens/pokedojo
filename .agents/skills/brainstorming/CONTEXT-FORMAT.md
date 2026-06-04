# CONTEXT.md Format

## Purpose

`CONTEXT.md` is a **domain glossary** — nothing else. No architecture diagrams,
no package boundaries, no tech stack. Those belong in `agent-patterns/` or ADRs.

The glossary gives agents (and humans) a compressed vocabulary so that:
- Variables, functions, and files use consistent names
- Conversations are concise ("card-normalizer" vs "the thing that turns BQ rows into Firestore docs")
- Agents spend fewer tokens thinking by having a precise shared language

## Structure

```md
# {Project Name} Domain Language

{One sentence: what this project is.}

## Language

**Term**:
One or two sentence definition of what it IS.
_Avoid_: synonym-1, synonym-2

**Another Term**:
Definition.
_Avoid_: confusing-name
```

## Rules

- **Be opinionated.** When multiple words exist for the same concept, pick the
  canonical one and list others under `_Avoid_`.
- **Keep definitions tight.** One or two sentences max. Define what it IS, not
  what it does or how it's implemented.
- **Only include terms specific to this project's domain.** General programming
  concepts (timeouts, error types, Effect patterns) don't belong even if the
  project uses them extensively. Ask: is this unique to PokeDojo, or a general
  concept? Only the former belongs.
- **Group terms under subheadings** when natural clusters emerge (e.g.,
  "Architecture terms", "TCG terms", "Naming conventions").
- **Implementation details are banned.** File paths, function names, exact
  configs — none of these belong. If a term needs implementation context,
  that context lives in `agent-patterns/` docs.

## When to Update

Update `CONTEXT.md` **inline during the brainstorming session** — the moment a
term resolves. Don't batch. Don't defer to "cleanup at the end."

### Adding a new term

A term earns a spot when:
1. It's used repeatedly in conversation and means something project-specific
2. Multiple words compete for the same concept (pick one, `_Avoid_` the rest)
3. A future agent would waste tokens guessing what it means

### Sharpening an existing term

When a brainstorming session reveals that an existing definition is wrong or
too vague, update it immediately. Note the change in the commit.

### Removing a term

If a concept is deprecated (e.g., "RegistryService" after architecture cleanup),
remove it from the glossary. Dead terms confuse agents.

## What Does NOT Belong

| Content type | Where it lives instead |
|-------------|----------------------|
| Package boundaries / responsibilities | `agent-patterns/architecture.md` |
| Data flow diagrams | `agent-patterns/ingest-architecture.md` |
| Tech stack versions | `docs/agents/version-baseline.md` |
| Architectural decisions | `docs/adr/NNNN-slug.md` |
| Implementation patterns | `agent-patterns/*.md` |
| User-facing terminology mapping | Can stay in CONTEXT.md under a "Public Language" section |
