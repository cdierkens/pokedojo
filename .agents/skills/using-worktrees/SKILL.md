---
name: using-worktrees
description: Use when starting feature work that needs isolation from current workspace. Ensures an isolated git worktree exists before any implementation begins.
---

# Using Git Worktrees

## Overview

Ensure work happens in an isolated workspace. Detect existing isolation first, then create if needed.

## Step 0: Detect Existing Isolation

```bash
GIT_DIR=$(cd "$(git rev-parse --git-dir)" 2>/dev/null && pwd -P)
GIT_COMMON=$(cd "$(git rev-parse --git-common-dir)" 2>/dev/null && pwd -P)

# Submodule guard
git rev-parse --show-superproject-working-tree 2>/dev/null
```

**If `GIT_DIR != GIT_COMMON` (and not a submodule):** Already in a worktree. Skip to setup.

**If in a normal repo:** Ask the user before creating:

> "Would you like me to set up an isolated worktree? It protects your current branch."

If declined, work in place.

## Step 1: Create Worktree

### Directory Selection (priority order)

1. User-declared preference in instructions
2. Existing `.worktrees/` directory at project root
3. Existing `worktrees/` directory at project root
4. Default to `.worktrees/` at project root

### Safety: Verify Directory is Gitignored

```bash
git check-ignore -q .worktrees 2>/dev/null
```

If NOT ignored, add to `.gitignore` and commit before proceeding.

### Create

```bash
BRANCH_NAME="feat/short-description"  # or fix/, refactor/
path=".worktrees/$BRANCH_NAME"

git worktree add "$path" -b "$BRANCH_NAME"
cd "$path"
```

**If permission error:** Report sandbox restriction, work in current directory instead.

## Step 2: Project Setup

```bash
pnpm install
```

## Step 3: Verify Clean Baseline

```bash
pnpm lint && pnpm typecheck && pnpm test
```

- **If passes:** Ready to implement.
- **If fails:** Report pre-existing failures, ask whether to proceed.

### Report

```
✅ Worktree ready at <path>
   Branch: <name>
   Tests: <N> passing
   Ready to implement.
```

## Branch Naming

| Type | Format |
|------|--------|
| Feature | `feat/<short-description>` |
| Fix | `fix/<short-description>` |
| Refactor | `refactor/<short-description>` |

## Quick Reference

| Situation | Action |
|-----------|--------|
| Already in worktree | Skip creation |
| In a submodule | Treat as normal repo |
| `.worktrees/` exists | Use it (verify ignored) |
| Neither exists | Create `.worktrees/`, add to `.gitignore` |
| Permission error | Work in place |
| Tests fail on clean branch | Report, ask user |

## Red Flags

- Never create a worktree inside another worktree
- Never skip the gitignore check for project-local directories
- Never proceed with failing baseline without asking
- Always run `pnpm install` after worktree creation
