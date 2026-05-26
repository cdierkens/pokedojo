---
name: writing-skills
description: Use when creating new skills, editing existing skills, or verifying skills work before deployment. TDD applied to process documentation.
---

# Writing Skills

## Overview

**Writing skills IS Test-Driven Development applied to process documentation.**

You write pressure scenarios (tests), watch agents fail without the skill (RED), write the skill document (GREEN), then close loopholes (REFACTOR).

## What is a Skill?

A **skill** is a reusable reference guide for proven techniques, patterns, or tools.

**Skills are:** Reusable techniques, patterns, reference guides
**Skills are NOT:** Narratives about how you solved something once

## When to Create

**Create when:**
- Technique wasn't intuitively obvious
- You'd reference this again across projects
- Others would benefit from the pattern

**Don't create for:**
- One-off solutions
- Standard practices well-documented elsewhere
- Project config (put in AGENTS.md)
- Things enforceable by linting (automate instead)

## Directory Structure

```
.agents/skills/
  skill-name/
    SKILL.md              # Main reference (required)
    supporting-file.*     # Only if needed
```

## SKILL.md Structure

### Frontmatter (Required)

```yaml
---
name: skill-name-with-hyphens
description: Use when [specific triggering conditions and symptoms]
---
```

**Description rules:**
- Start with "Use when..."
- Describe triggering CONDITIONS, not what the skill does
- Never summarize the skill's workflow in the description
- Keep under 500 characters

### Body Structure

```markdown
# Skill Name

## Overview
Core principle in 1-2 sentences.

## When to Use
Bullet list with symptoms and use cases.

## The Process / Core Pattern
Steps, before/after comparisons, code examples.

## Common Mistakes
What goes wrong + how to fix.

## Red Flags
Never/always lists for quick scanning.
```

## The Iron Law

```
NO SKILL WITHOUT A FAILING TEST FIRST
```

- Write skill before testing? DELETE IT. Start over.
- Edit skill without testing? Same violation.
- "Simple addition"? Still test it.

## Testing Skills

### For Discipline Skills (rules/requirements)

Test with pressure scenarios:
- Does the agent follow the rule under stress?
- What rationalizations does it use to skip?
- Add explicit counters for each rationalization

### For Technique Skills (how-to guides)

Test with application scenarios:
- Can the agent apply the technique correctly?
- Are there gaps in the instructions?

### For Reference Skills (documentation)

Test with retrieval scenarios:
- Can the agent find the right information?
- Are common use cases covered?

## Bulletproofing Against Rationalization

Skills that enforce discipline need to resist workarounds:

```markdown
# ❌ Weak
Write code before test? Delete it.

# ✅ Strong
Write code before test? DELETE IT. Start over.

**No exceptions:**
- Don't keep it as "reference"
- Don't "adapt" it while writing tests
- Delete means delete
```

Build a rationalization table from observed failures:

```markdown
| Excuse | Reality |
|--------|---------|
| "Too simple to test" | Simple skills still have gaps |
| "I'll test if problems come up" | Test BEFORE deploying |
```

## Naming Conventions

- Use active voice, verb-first gerunds
- ✅ `brainstorming` not `brainstorm-process`
- ✅ `writing-plans` not `plan-creation`
- ✅ `using-worktrees` not `worktree-management`

## Token Efficiency

- Keep frequently-loaded skills under 200 words
- Move heavy reference to separate files
- Use cross-references instead of repeating content
- One excellent example beats many mediocre ones

## Common Mistakes

| Mistake | Fix |
|---------|-----|
| Description summarizes workflow | Only describe WHEN to use |
| Skill too long (1000+ words) | Split into focused skills |
| No pressure testing | Test before deploying |
| Vague "see also" references | Use explicit "Invoke X skill" |
| Multiple examples of same pattern | One great example is enough |
