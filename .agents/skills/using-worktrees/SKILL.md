---
name: using-worktrees
description: Use when starting feature work that needs isolation from the current workspace.
---

# Using Git Worktrees

## Overview

Ensure work happens in an isolated workspace. Detect existing isolation first, then create if needed. **Always create off the latest `origin/main`** — a worktree created off a stale local checkout silently forks the feature, and CI runs against the PR merge commit, so every integration issue surfaces there instead of locally.

## Primary checkout invariant

The primary checkout stays on `main`, clean, and fast-forwarded to `origin/main`.
Feature, fix, refactor, and review branches always live in a worktree; never leave
one checked out in the primary.

After a branch is merged:

```bash
PRIMARY=$(git worktree list --porcelain | awk '/^worktree /{print $2; exit}')
git -C "$PRIMARY" fetch origin main --prune
git -C "$PRIMARY" switch main
git -C "$PRIMARY" merge --ff-only origin/main
git worktree remove <worktree>
git branch -d <branch>
git -C "$PRIMARY" status -sb   # must not show [behind N]
```

If the primary is dirty, stop and move the uncommitted work to a named
worktree/branch first; never overwrite it.

## Step 0: Detect Existing Isolation

```bash
GIT_DIR=$(cd "$(git rev-parse --git-dir)" 2>/dev/null && pwd -P)
GIT_COMMON=$(cd "$(git rev-parse --git-common-dir)" 2>/dev/null && pwd -P)

# Submodule guard
git rev-parse --show-superproject-working-tree 2>/dev/null
```

**If `GIT_DIR != GIT_COMMON` (and not a submodule):** Already in a worktree. Skip to setup.

**If in a normal repo:** create a worktree. Do not work in the primary unless the
user explicitly asks; if they do, return the primary to clean `main` afterwards.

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

# Base off the LATEST main — never the current checkout's HEAD.
# A stale base silently forks the feature; CI runs the PR merge commit, so
# the result is green locally and red in CI (e.g. a `main` type/API change
# your branch predates). Fetch first, then branch from origin/main.
git fetch origin main --prune
git worktree add "$path" -b "$BRANCH_NAME" origin/main
cd "$path"
```

**Base branch:** default to `origin/main`. Only branch off a different branch when the user explicitly asks (e.g. stacking on an open feature PR).

**If permission error:** Report sandbox restriction, work in current directory instead.

## Step 2: Project Setup

```bash
pnpm install
```

## Step 2b: Copy gitignored local config/env files

A worktree is a fresh checkout, so **gitignored files do not exist in it**. These
are often required to run the app locally, and their absence fails in confusing
ways (e.g. an empty `VITE_FIREBASE_API_KEY` throws `auth/invalid-api-key`, killing
client hydration → "no loading states, full page loads" with no console error
pointing at the missing file).

Copy every local-only file from the **primary checkout** into the worktree:

```bash
# Copy each gitignored-but-present file from the primary checkout into this worktree
git -C <PRIMARY_CHECKOUT> ls-files --others --ignored --exclude-standard \
  | grep -vE '^\.worktrees/' | while read -r f; do
    [ -f "<PRIMARY_CHECKOUT>/$f" ] || continue
    [ -f "$f" ] || { mkdir -p "$(dirname "$f")"; cp "<PRIMARY_CHECKOUT>/$f" "$f"; }
  done
```

The key one in this repo is `apps/web/.env` (Firebase/Vite config). Verify it, then
restart the dev server (vite reads env at startup) and confirm the app hydrates
(client navigation works; interactive elements respond — not full page loads).

> Do NOT commit these files — they are gitignored by design (they contain
> secrets). `git status` must stay clean after copying.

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
| Stale base risk | Always `git fetch origin main --prune` + `git worktree add … origin/main`; never branch off the current checkout's HEAD |
| Gitignored env/config missing (e.g. `apps/web/.env`) | Copy from primary checkout (Step 2b); missing → hydration/auth failures |
| Permission error | Work in place |
| Tests fail on clean branch | Report, ask user |

## Red Flags

- Never create a worktree inside another worktree
- Never skip the gitignore check for project-local directories
- Never proceed with failing baseline without asking
- Always run `pnpm install` after worktree creation
- **Never create a worktree off the current checkout's HEAD without fetching `origin/main` first** — a stale base forks the feature, and CI (running the PR merge commit) breaks with errors your local checkout can't reproduce
- Never assume gitignored env/config (e.g. `apps/web/.env`) exists in the worktree — copy it from the primary checkout (Step 2b)
- Never treat "no loading states / full page loads / dead UI" as a bug in app code before ruling out a missing client env file (Step 2b)
- Never leave the primary on a feature branch
- Never finish with the primary checkout showing `[behind N]`; fetch and fast-forward it after every merge
- Never overwrite a dirty primary to force a sync; move the uncommitted work to a worktree first
