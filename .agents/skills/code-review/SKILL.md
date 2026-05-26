---
name: code-review
description: Use after implementation is complete, before opening a PR. Reviews work against the plan and spec for correctness, missed requirements, and code quality.
---

# Code Review

## When to Use

- After completing all implementation tasks
- Before opening a PR
- When stuck and want a fresh perspective on the code

## The 3-Lens Review

### Lens 1: Spec Compliance

Does the implementation satisfy the spec/plan?

- [ ] Every acceptance criterion is met
- [ ] No spec requirements were skipped or partially implemented
- [ ] Edge cases from the spec are handled
- [ ] Error types match what the spec defined

### Lens 2: Code Quality

Is the code well-written?

- [ ] Effect patterns used correctly (no try/catch, no bare promises)
- [ ] Explicit error types (no `unknown` in Effect signatures)
- [ ] Services use Layers for DI (no global singletons)
- [ ] Schema validation at boundaries (not type assertions)
- [ ] No dead code or commented-out code
- [ ] Functions are focused (single responsibility)
- [ ] Naming is clear and consistent

### Lens 3: Testing

Are tests comprehensive?

- [ ] Every public function/service method has tests
- [ ] Happy path AND error paths tested
- [ ] Edge cases covered (empty input, null, large data)
- [ ] Tests are isolated (no shared mutable state)
- [ ] Tests verify behavior, not implementation details
- [ ] No test is testing the same thing as another

## Review Process

1. **Get the diff:**
   ```bash
   git diff main...HEAD --stat
   git diff main...HEAD
   ```

2. **Check each lens** — document findings by severity:
   - 🔴 **Critical** — bugs, security issues, data loss risk → must fix
   - 🟡 **Important** — missing error handling, untested paths → should fix
   - 🟢 **Minor** — naming, style, minor improvements → nice to have

3. **Report findings:**
   ```
   ## Review Summary

   ### Critical (must fix)
   - [finding]

   ### Important (should fix)
   - [finding]

   ### Minor (nice to have)
   - [finding]

   ### Strengths
   - [what's done well]
   ```

4. **Act on findings:**
   - Fix all Critical issues immediately
   - Fix Important issues before PR
   - Note Minor issues (fix if quick, otherwise skip)

## Effect-Specific Checks

- [ ] No `console.log/warn/error` — use `Effect.log*`
- [ ] No `try/catch/throw` — use Effect error channel
- [ ] No `new Promise()` — use `Effect.tryPromise`
- [ ] No `Promise.all()` — use `Effect.all`
- [ ] Schema validation uses `@effect/schema`, not Zod
- [ ] Services defined with Tags and Layers
- [ ] Error types are explicit union members, not `Error | unknown`

## Pre-PR Verification

After review fixes are applied:

```bash
pnpm lint
pnpm typecheck
pnpm test
```

All must pass. Then proceed to open the PR.
