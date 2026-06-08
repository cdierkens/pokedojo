---
name: checking-git-state
description: Use when you need to know current branch, sync status, what's merged, or whether you're working on stale code.
---

# Checking Git State

## Before Any Work

```bash
git fetch origin
git status
git log --oneline -5
```

## Common Checks

**What branch am I on?**
```bash
git branch --show-current
```

**Is my branch up to date with main?**
```bash
git fetch origin && git log --oneline origin/main..HEAD
# Empty = up to date. Shows commits = you have local work.
```

**Is main ahead of my branch?**
```bash
git log --oneline HEAD..origin/main
# Empty = nothing new on main. Shows commits = main has moved.
```

**What was the last commit?**
```bash
git log --oneline -1
```

**Are there uncommitted changes?**
```bash
git status --short
```

## Rules

- **Always fetch before comparing** — stale refs cause wrong answers
- **Never assume** main is up to date — always `git fetch origin` first
- If user says "I merged it", verify: `gh pr view <number> --json state,mergedAt`
- If the PR is merged, pull: `git checkout main && git pull --rebase`
