---
name: finishing-branch
description: Use when implementation is complete and all tests pass. Guides completion by verifying tests, presenting structured options (merge/PR/keep/discard), and cleaning up.
---

# Finishing a Development Branch

## Overview

Verify tests → Present options → Execute choice → Clean up.

## Step 1: Verify Everything Passes

```bash
pnpm lint
pnpm typecheck
pnpm test
```

**If anything fails:** Stop. Fix it first. Don't proceed with broken code.

## Step 2: Present Options

```
✅ All checks pass. What would you like to do?

1. Push and create a Pull Request
2. Merge back to main locally
3. Keep the branch as-is (I'll handle it later)
4. Discard this work
```

## Step 3: Execute Choice

### Option 1: Push and Create PR

```bash
git push -u origin <branch>

gh pr create \
  --base main \
  --head <branch> \
  --title "<type>(<scope>): <description>" \
  --body "## Summary
<what changed and why>

## Changes
- <list key changes>

## Testing
- <how it was tested, test count>"
```

### Option 2: Merge Locally

```bash
git checkout main
git pull origin main
git merge <branch>
# Verify tests still pass on merged result
pnpm test
git branch -d <branch>
```

### Option 3: Keep As-Is

Report status and stop:
```
Branch: <name>
Commits: <count> ahead of main
Status: All tests passing
```

### Option 4: Discard

**Confirm first:**
```
⚠️  This will permanently delete:
- Branch: <name>
- Commits: <list>

Type 'discard' to confirm.
```

Only after confirmation:
```bash
git checkout main
git branch -D <branch>
```

## PR Title Convention

Use conventional commit format:
- `feat(scope): description` — new feature
- `fix(scope): description` — bug fix
- `chore(scope): description` — maintenance
- `refactor(scope): description` — code restructure

## Red Flags

- Never proceed with failing tests
- Never merge without verifying tests on the merged result
- Never delete work without explicit confirmation
- Never force-push without explicit request
- Always push before creating PR (don't rely on `gh` to auto-push)
