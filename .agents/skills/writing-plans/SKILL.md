---
name: writing-plans
description: Use when an approved spec or design needs to be converted into implementation tasks.
---

# Writing Plans

## Overview

Convert an approved spec into a step-by-step implementation plan where every task is small, complete, and verifiable. Plans are saved to the session plan file.

## Two-Pass Planning (MANDATORY)

Planning happens in two distinct passes. Do NOT skip or merge them.

### Pass 1: Task Decomposition (behavioral)
Break the work into ordered tasks. Each task gets:
- A gerund-form title
- The files it touches
- What behavior changes and why
- Dependencies on other tasks

Present this to the user for approval before proceeding. This is the "what and why" pass.

### Pass 2: Edit Specification (surgical)
After task list is approved, **read every file that will be edited**, then produce exact edits:
- `old_str`: copied verbatim from the current source (enough context to be unique)
- `new_str`: the exact replacement code
- New files get complete file contents

This is the "how, exactly" pass. The implementing agent applies these edits mechanically — no reasoning about what to change, where to cut, or what the surrounding code looks like.

**Why two passes matter:** Pass 1 is cheap (no file reads needed). Pass 2 is expensive but precise. If the user changes the task list, you only redo Pass 1. Once Pass 2 is done, implementation is mechanical.

### Red Flags — Plan Needs More Specificity
If your plan contains any of these, you skipped Pass 2:
- "Change X to Y" without showing the exact current code
- Describing edits in prose instead of old_str → new_str
- Words like "figure out", "decide", "choose" (reasoning leaked to implementer)
- Code that you wrote from memory without reading the actual file

## Plan Structure

### Pass 1 Output (for user approval)

```markdown
# [Feature Name] — Task Breakdown

## Task 1: [Gerund-form title]
**Files:** `exact/path/to/file.ts`
**Behavior:** What changes and why (1-2 sentences)
**Depends on:** (none | Task N)

## Task 2: ...
```

### Pass 2 Output (after approval, saved to plan.md)

```markdown
# [Feature Name] — Implementation Plan

## Task 1: [Gerund-form title]
**Files:** `exact/path/to/file.ts`

### Edit 1.1: [what this edit does]
**File:** `exact/path/to/file.ts`
old_str:
```
(exact current code, copied from file — enough lines for unique match)
```
new_str:
```
(exact replacement code)
```

### Edit 1.2: [what this edit does]
...

### Test: [verification command]
```bash
pnpm --filter <package> test -- --grep "test name"
# Expected: PASS
```

### Commit
```bash
git commit -m "feat(scope): description"
```
```

## Rules

### Task Size
- Each task: **2-5 minutes** of work
- If a task feels bigger, split it
- One concept per task (don't mix concerns)

### Completeness — NO Reasoning Left for Implementer

**Pass 2 edits must contain:**
- `old_str` copied verbatim from the file (the planner MUST read the file first)
- `new_str` with complete replacement code (no placeholders)
- Every import, every type annotation, every changed call site
- For new files: complete file contents

**The implementing agent's job is ONLY:**
1. Apply the edit (old_str → new_str)
2. Run the verification command
3. Commit with the provided message

**If the implementer needs to:**
- Open a file and figure out where to make a change → plan failed
- Decide between two approaches → plan failed  
- Write code that isn't in the plan → plan failed
- Fix type errors from missing call-site updates → plan failed

**Banned phrases in plans:**
- "implement the logic"
- "add appropriate error handling"
- "similar to the above"
- "etc."
- "fill in the details"
- Any `...` or `// TODO`

### TDD Structure

Every task follows RED → GREEN → REFACTOR:
1. Write failing test (RED)
2. Verify it fails (confirm RED)
3. Write minimal code to pass (GREEN)
4. Verify it passes (confirm GREEN)
5. Refactor if needed
6. Commit

### Ordering

- Dependencies first (types/schemas → services → consumers)
- Each task builds on previous — never reference code that hasn't been written yet
- Integration tests come after unit tests

## Self-Review Checklist

Before presenting the plan:

- [ ] **Pass 1 approved** by user before starting Pass 2
- [ ] **Every file read** — planner opened every file it plans to edit
- [ ] **old_str is verbatim** — copied from the file, not written from memory
- [ ] **new_str is complete** — no placeholders, no "implement X here"
- [ ] **All call sites updated** — if a signature changes, every caller is edited
- [ ] **No reasoning deferred** — implementer applies edits, doesn't make decisions
- [ ] Tasks ordered by dependency
- [ ] Each task is 2-5 minutes
- [ ] Commit messages use conventional format
- [ ] Plan covers 100% of the spec

## Plan Storage

Save plans to the repo for historical reference:

```
.agents/plans/<branch-name>.md
```

Example: `.agents/plans/fix-watermark-race-condition.md`

The plan file lives in the repo alongside the code it describes. This provides:
- **History** — git log shows when plans were written and by whom
- **Traceability** — PRs include the plan that guided the implementation
- **Learning** — future agents and humans can read past plans to understand decisions

Also track task status in the session database:

```sql
UPDATE todos SET status = 'done' WHERE id = 'task-1';
```

Update the plan file in the repo as tasks complete (mark tasks with ✅ or ❌).

## Handoff

After plan approval, execute tasks using `test-driven-development` discipline for each one.

## Common Mistakes

| Mistake | Fix |
|---------|-----|
| Tasks too big (15+ min) | Split until each is 2-5 min |
| Placeholder code | Write the real code in the plan |
| Missing test step | Every task starts with a failing test |
| Wrong order | Dependencies before dependents |
| Vague verification | "Tests pass" → exact command + expected output |
| Mixing concerns | One concept per task |
| Describing edits in prose | Read the file, produce old_str → new_str |
| Skipping Pass 1 approval | Always get task list approved before Pass 2 |
| Writing code from memory | Read the actual file — names, imports, and context drift |
| Missing call-site edits | If you change a signature, grep for all callers |
