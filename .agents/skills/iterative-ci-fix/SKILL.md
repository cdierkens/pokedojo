---
name: iterative-ci-fix
description: Use when CI fails with typecheck, lint, or test errors and you need to fix them
---

# Iterative CI Fix

## Overview

**Core principle:** Never guess at CI fixes. Run the failing command locally, watch it fail, fix, run again until green.

**The trap:** CI failure logs show the error, but agents rationalize "I know the fix" and push without verifying. This wastes rounds and pollutes git history.

## When to Use

- CI reports typecheck errors, lint failures, or test failures
- You receive a CI failure log and need to fix it
- Any time a command exits non-zero

## The Rule

```
NO PUSH WITHOUT LOCAL VERIFICATION
```

**Every failing command must go through this cycle:**

1. **Run the failing command locally** — see the actual error output
2. **Fix ONE error** — make the minimal change
3. **Run the command again** — verify it passes (or shows fewer errors)
4. **Repeat** until the command exits 0
5. **Commit** only after local verification

## What NOT to Do

- Don't read a CI log and guess the fix
- Don't push hoping it works
- Don't fix multiple errors at once without verifying each
- Don't say "this should fix it" without running the command
- Don't skip verification because "it's obviously clear"

## Rationalization Table

| Excuse | Reality |
|--------|---------|
| "I can see the error in the log, I know the fix" | Logs lack context. Run it locally. |
| "It'll be faster to just push" | Each failed push costs a full CI cycle (~2 min). Local verification takes seconds. |
| "I'll fix all errors at once" | Fixing one reveals cascading errors. Iterate. |
| "The command takes too long to run" | If it takes 10s locally vs 2min CI round-trip, you're saving time. |
| "I already fixed it, no need to verify" | Untested fixes are guesses. Verify. |

## Red Flags

- About to push without running the failing command locally
- Saying "this should fix it" without evidence
- Fixing multiple errors in one commit without intermediate verification
- Reading CI logs and immediately writing code

**All of these mean: STOP. Run the command locally first.**

## Example

```
CI fails with: "error TS6133: 'Foo' is declared but never read"

❌ BAD: Edit file, push, hope it works
✅ GOOD:
  1. Run: pnpm type-check → see the error locally
  2. Fix: remove unused import
  3. Run: pnpm type-check → verify 0 errors
  4. Commit and push
```

## Multiple Commands Failing

If CI fails on both `lint` and `type-check`:
1. Fix `lint` first — run `pnpm lint` until green
2. Then fix `type-check` — run `pnpm type-check` until green
3. Verify both pass together: `pnpm lint && pnpm type-check`
4. Commit only after both are green locally
