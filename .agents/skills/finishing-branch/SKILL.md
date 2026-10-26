---
name: finishing-branch
description: Use when implementation is complete, tests pass, and the branch needs an integration decision (merge/PR/keep/discard).
---

# Finishing a Development Branch

## Overview

Verify tests → Present options → Execute choice → Sync primary + remove worktree.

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

Then run Step 4 after the PR merges.

### Option 2: Merge Locally

With the feature branch in its worktree and the primary on clean `main`:

```bash
PRIMARY=$(git worktree list --porcelain | awk '/^worktree /{print $2; exit}')
git -C "$PRIMARY" fetch origin main --prune
git -C "$PRIMARY" switch main
git -C "$PRIMARY" merge <branch>
# Verify tests still pass on merged result
pnpm test
```

Then run Step 4 to remove the worktree, delete the branch, and fast-forward the
primary.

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
git worktree remove --force <worktree>   # if the branch lives in a worktree
git branch -D <branch>
```

## Step 4: Sync the primary and remove the worktree

After the branch lands (PR merged or local merge), return the primary checkout to
clean `main` and remove the worktree:

```bash
PRIMARY=$(git worktree list --porcelain | awk '/^worktree /{print $2; exit}')
git -C "$PRIMARY" fetch origin main --prune
git -C "$PRIMARY" switch main
git -C "$PRIMARY" merge --ff-only origin/main
git worktree remove <worktree>
git branch -d <branch>
git -C "$PRIMARY" status -sb   # must not show [behind N]
```

If the primary is dirty, stop; move the uncommitted work to a named
worktree/branch first. Never leave the primary on a feature branch or behind.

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
- Never finish with the primary on a feature branch
- Never finish with the primary showing `[behind N]`
- Never overwrite a dirty primary to force a sync; move the uncommitted work to a worktree first
