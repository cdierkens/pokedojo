---
name: writing-plans
description: Use when you have an approved spec/design and need to break it into bite-sized implementation tasks. Every task must be 2-5 minutes with exact file paths, complete code, and verification steps.
---

# Writing Plans

## Overview

Convert an approved spec into a step-by-step implementation plan where every task is small, complete, and verifiable. Plans are saved to the session plan file.

## Plan Structure

```markdown
# [Feature Name] — Implementation Plan

## Spec Reference
[Link or summary of the approved spec]

## Task 1: [Gerund-form title]
**Files:** `exact/path/to/file.ts`

### Step 1: Write failing test
```typescript
// Complete test code — no placeholders
```

### Step 2: Run test, verify it fails
```bash
pnpm --filter <package> test -- --grep "test name"
# Expected: FAIL — "expected X but got Y"
```

### Step 3: Write minimal implementation
```typescript
// Complete implementation code
```

### Step 4: Run test, verify it passes
```bash
pnpm --filter <package> test -- --grep "test name"
# Expected: PASS
```

### Step 5: Commit
```bash
git add .
git commit -m "feat(scope): description"
```

---

## Task 2: [Next task]
...
```

## Rules

### Task Size
- Each task: **2-5 minutes** of work
- If a task feels bigger, split it
- One concept per task (don't mix concerns)

### Completeness — NO Placeholders

**Every step must contain:**
- Exact file paths (not "the test file" — say `apps/ingest/src/__tests__/scraper.test.ts`)
- Complete code (not `// implement logic here` — write the actual code)
- Exact commands with expected output
- The commit message to use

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

- [ ] Every task has exact file paths
- [ ] Every step has complete code (no placeholders)
- [ ] Every task has a verification command with expected output
- [ ] Tasks are ordered by dependency
- [ ] Each task is 2-5 minutes
- [ ] TDD structure in every task (test first)
- [ ] Commit messages use conventional format
- [ ] Plan covers 100% of the spec (nothing missing)
- [ ] No task depends on unwritten code from a later task

## Plan Storage

Save the plan to the session's `plan.md` file. Update it as tasks complete:

```sql
UPDATE todos SET status = 'done' WHERE id = 'task-1';
```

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
