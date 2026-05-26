---
name: test-driven-development
description: Use during implementation. Enforces RED-GREEN-REFACTOR — no production code without a failing test first. If code was written before a test, DELETE IT and start over.
---

# Test-Driven Development

## The Iron Law

**No production code exists without a failing test that demanded it.**

Write code before the test? **DELETE IT.** Start over with the test.

This is not negotiable. This is not flexible. This is the process.

## RED → GREEN → REFACTOR

### RED: Write a Failing Test

```typescript
it("should return parsed articles from HTML", () => {
  const html = `<div class="article"><h2>Title</h2><p>Body</p></div>`
  const result = parseArticles(html)
  expect(result).toEqual([{ title: "Title", body: "Body" }])
})
```

Run it. **Verify it fails.** If it passes, your test is wrong (testing nothing).

```bash
pnpm --filter <package> test -- --grep "should return parsed articles"
# Expected: FAIL — parseArticles is not defined
```

### GREEN: Write Minimal Code

Write the **smallest amount of code** that makes the test pass. Not elegant code. Not complete code. The minimum.

```typescript
export function parseArticles(html: string) {
  // Minimal implementation that passes the test
  ...
}
```

Run it. **Verify it passes.**

```bash
pnpm --filter <package> test -- --grep "should return parsed articles"
# Expected: PASS
```

### REFACTOR: Clean Up

Now (and only now) improve the code:
- Extract helpers
- Improve naming
- Remove duplication
- Add Effect patterns

Run tests again. **Still green?** Commit.

### COMMIT

```bash
git add .
git commit -m "feat(scope): description"
```

One commit per RED-GREEN-REFACTOR cycle.

## Common Rationalizations (All Wrong)

| What you tell yourself | Why it's wrong |
|----------------------|---------------|
| "I'll write the test right after" | You won't. And you'll write a test that confirms the code, not specifies behavior. |
| "This is too simple to test" | Simple code with a test stays simple. Simple code without a test becomes complex. |
| "I just need to spike this first" | Spikes are fine — but delete the spike and TDD the real version. |
| "The test would be trivial" | Trivial tests catch trivial regressions. Write it. |
| "I know exactly what this should do" | Then writing the test first will take 30 seconds. Do it. |
| "Testing this is hard" | If it's hard to test, the design is wrong. Fix the design. |
| "I'm just refactoring" | Refactoring requires existing green tests. If they don't exist, write them first. |

## Verification Checklist

Before marking any task complete:

- [ ] Test was written BEFORE implementation
- [ ] Test was verified to FAIL before writing code
- [ ] Implementation is MINIMAL (passes test, nothing more)
- [ ] Test passes after implementation
- [ ] No untested production code was added
- [ ] Commit message follows conventional format

## What "Minimal" Means

❌ **Not minimal:**
```typescript
export function parseArticles(html: string): Article[] {
  // Full DOM parser, error handling, edge cases, retry logic
}
```

✅ **Minimal:**
```typescript
export function parseArticles(html: string): Article[] {
  // Just enough to pass the current test
  // More tests will drive more implementation
}
```

Each new test drives one more behavior. The implementation grows organically through tests.

## Effect-TS and TDD

For Effect services, the test drives the interface:

```typescript
// RED: Test defines what the service should do
it("should fetch and parse articles", async () => {
  const result = await Effect.runPromise(
    ArticleScraper.pipe(
      Effect.flatMap(scraper => scraper.getArticles("https://example.com")),
      Effect.provide(TestLayer)
    )
  )
  expect(result).toEqual([...])
})
```

Then implement the service to make it green.

## Integration with Plan Execution

When executing a plan:
1. Read the task's test step
2. Write the test (RED)
3. **STOP and verify it fails** — this is the most-skipped step
4. Write the implementation (GREEN)
5. **STOP and verify it passes**
6. Refactor if needed
7. Commit
8. Move to next task

## Red Flags — STOP Immediately

- You wrote implementation before a test → DELETE and restart
- Test passes without writing new code → Test is wrong
- You're testing implementation details, not behavior → Rewrite test
- You skipped the "verify it fails" step → Go back and verify
- You're writing multiple tests before any implementation → Write one test, make it pass, repeat
