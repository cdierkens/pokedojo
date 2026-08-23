---
name: effect-preflight
description: Use when writing or modifying any TypeScript file to enforce Effect patterns before coding begins
---

# Effect Preflight Checklist

**When to load:** BEFORE writing or modifying any `.ts` file in this repo.

This is a mandatory step-by-step checklist. Complete each item in order.
Do not skip steps. If a step doesn't apply, explicitly say "N/A — [reason]".

**Grounding first:** if the code reasons about cards, game rules, legality, or
gameplay, read `docs/agents/domain-grounding.md` before writing — card facts are
verified against `pnpm ops cards`, never training data.

---

## Pre-Coding Checklist

### Step 1: Identify the Effect boundary

- [ ] Is this code inside an Effect pipeline (`Effect.gen`, `Effect.map`, etc.)?
- [ ] Is this a CLI entrypoint that runs `Effect.runPromise`?
- [ ] Is this a React Router loader/action that calls `Effect.runPromise`?

> All side-effects MUST live inside Effect pipelines. The ONLY place you
> exit the Effect world is at the boundary: `Effect.runPromise(program)`.

### Step 2: Verify import style

```ts
// ✅ Correct (this repo's convention)
import { Effect, Schema, Data, Context, Layer, Duration } from "effect";

// ✅ Also acceptable for Schema-heavy files
import * as S from "effect/Schema";
```

### Step 3: Error handling — NEVER use these patterns

| ❌ Banned | ✅ Use Instead |
|-----------|----------------|
| `try { } catch (e) { }` | `Effect.try({ try: () => ..., catch: (e) => new MyError({ ... }) })` |
| `throw new Error(...)` | `Effect.fail(new MyTaggedError({ ... }))` |
| `throw new Response(...)` | Return `Effect` that fails, map to Response at boundary |
| `new Promise((resolve, reject) => ...)` | `Effect.async((resume) => { ... resume(Effect.succeed(x)) })` |
| `Promise.all([a, b])` | `Effect.all([a, b], { concurrency: "unbounded" })` |
| `await somePromise` | `yield* Effect.tryPromise({ try: () => somePromise, catch: ... })` |
| `somePromise.then(...)` | `Effect.map(effect, (value) => ...)` |

### Step 4: Logging — NEVER use console

| ❌ Banned | ✅ Use Instead |
|-----------|----------------|
| `console.log(msg)` | `yield* Effect.logInfo(msg)` |
| `console.warn(msg)` | `yield* Effect.logWarning(msg)` |
| `console.error(msg)` | `yield* Effect.logError(msg)` |
| `console.debug(msg)` | `yield* Effect.logDebug(msg)` |

> For CLI scripts at the top-level boundary (outside Effect), use
> `process.stdout.write(msg + "\n")` — but prefer keeping output inside
> the Effect pipeline.

### Step 5: Configuration — NEVER read env directly

| ❌ Banned | ✅ Use Instead |
|-----------|----------------|
| `process.env.MY_VAR` | Effect `Config` layer (ideal) or read once at Layer construction |

> Exception: Reading env in a `Layer.effect(...)` constructor is acceptable
> since it runs once at startup. Do NOT read `process.env` inside `Effect.gen`
> business logic.

### Step 6: Data validation — ALWAYS use Effect Schema

| ❌ Banned | ✅ Use Instead |
|-----------|----------------|
| `as MyType` | `Schema.decodeUnknown(MySchema)(data)` |
| `zod.parse(data)` | `Schema.decodeUnknown(MySchema)(data)` |
| `JSON.parse(text) as T` | `Effect.try({ try: () => JSON.parse(text), catch: ... })` then `Schema.decodeUnknown` |
| Type assertion of any kind | Type guard function or Schema decode |

### Step 7: Service dependencies — Use Layers

| ❌ Banned | ✅ Use Instead |
|-----------|----------------|
| Global singletons | `Context.Tag` + `Layer.effect(...)` |
| `new MyService()` at module level | `Layer.succeed(MyService, impl)` |
| Passing config as function args | Inject via Layer/Context |

### Step 8: Define errors BEFORE writing logic

Before implementing a function:
1. Define `TaggedError` classes for each failure mode
2. Add them to the function's `E` type parameter
3. THEN write the logic

```ts
// Step 8a: Define errors first
class FetchError extends Data.TaggedError("FetchError")<{
  readonly message: string;
  readonly status?: number;
}> {}

// Step 8b: Declare the full signature
const fetchData = (url: string): Effect.Effect<Data, FetchError, HttpClient> =>
  Effect.gen(function* () {
    // Step 8c: Now implement
  });
```

### Step 9: Final self-check before committing

- [ ] No `as` assertions anywhere (ESLint enforces this)
- [ ] No `console.*` calls (ESLint enforces this)
- [ ] No `try/catch` or `throw` (ESLint enforces this)
- [ ] No `new Promise()` or `Promise.all` (ESLint enforces this)
- [ ] Every Effect has explicit `E` type (not `unknown` or `never` when it can fail)
- [ ] Every side-effect is inside an Effect pipeline
- [ ] Schema validation at every external boundary (API, DB, file, env)
- [ ] Errors defined as `Data.TaggedError` with `_tag` discriminant
- [ ] Services injected via Layers, not imported globals
- [ ] Run `pnpm lint && pnpm typecheck` — both pass

---

## Pattern Reference

For code examples (HTTP fetch, CLI entrypoints, retries, etc.), see:
- `agent-patterns/effect-core.md` — constructors, gen, error handling, retry
- `agent-patterns/effect-schema.md` — validation patterns
- `agent-patterns/effect-layers.md` — DI and testing

### Extended Pattern Library (304 patterns)

When encountering an unfamiliar Effect pattern or designing a new architecture boundary:

1. **Search:** `pnpm ep search "keyword"` — finds pattern IDs by topic
2. **Quick view:** `pnpm ep show <pattern-id> --json` — returns code example (good example only)
3. **Full reference:** `cat vendor/effect-patterns/content/published/patterns/<category>/<id>.mdx` — includes rationale, anti-patterns, strategy tables

**When to consult:**
- Designing new Layer/service architecture
- Implementing unfamiliar Effect primitives (Streams, Scheduling, Concurrency)
- Complex error handling or Cause manipulation
- Data pipeline patterns (dead letter queues, backpressure, batching)
- Testing strategies (property-based, mocking services)

**When to skip:**
- Following established repo patterns already in `agent-patterns/`
- Routine route/loader changes
- Small bug fixes where the pattern is clear

**Categories:** core-concepts, error-management, schema, resource-management, concurrency, streams, building-apis, building-data-pipelines, domain-modeling, making-http-requests, observability, platform, scheduling, testing, tooling-and-debugging, getting-started
