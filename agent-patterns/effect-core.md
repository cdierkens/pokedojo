# Effect Core Patterns

> **Target:** Effect 3.21.2  
> **Do NOT use:** Effect v4 APIs

## Effect<A, E, R>

The core type. Every Effect has:
- `A` — success type
- `E` — error type (explicit, never `unknown`)
- `R` — required services (dependencies)

```ts
import { Effect } from 'effect';

// Effect<string, NotFoundError, Database>
const getUser = (id: number): Effect.Effect<string, NotFoundError, Database> =>
  Effect.gen(function* () {
    const db = yield* Database;
    const user = yield* db.findById(id);
    if (!user) return yield* new NotFoundError(id);
    return user.name;
  });
```

## Constructors

```ts
// Synchronous success
Effect.succeed(42);

// Synchronous failure
Effect.fail(new Error("oops"));

// Sync computation (may throw)
Effect.sync(() => JSON.parse(raw));

// Promise-based
Effect.promise(() => fetch("/api/data"));

// Try/catch with explicit error mapping
Effect.tryPromise({
  try: () => fetch("/api/data"),
  catch: (e): FetchError => new FetchError(e)
});

// From Option
Effect.fromOption(maybeValue, () => new NotFoundError());

// From Either
Effect.fromEither(eitherResult);
```

## Effect.gen (The Pipeline)

```ts
Effect.gen(function* () {
  const a = yield* Effect.succeed(1);
  const b = yield* Effect.succeed(2);
  return a + b;
});
```

**Rules:**
- `yield*` unwraps an `Effect` to its success value
- If any step fails, the whole pipeline short-circuits
- The return type is inferred from the final `return`

## Error Handling

**NEVER use blanket try/catch. Always map errors explicitly.**

```ts
// Map error type
Effect.mapError(effect, (e): AppError => new AppError(e));

// Catch and recover
Effect.catchAll(effect, (e) => Effect.succeed(fallback));

// Catch specific errors
Effect.catchTags(effect, {
  NotFoundError: () => Effect.succeed(null),
  ValidationError: (e) => Effect.fail(e)
});

// Retry with schedule
Effect.retry(effect, Schedule.exponential("100 millis").pipe(
  Schedule.compose(Schedule.recurs(5))
));

// Timeout
Effect.timeout(effect, Duration.seconds(5));
```

## Combinators

```ts
// Sequential (stops on first failure)
Effect.all([a, b, c]);

// Parallel (runs all, collects all errors)
Effect.all([a, b, c], { concurrency: "unbounded" });

// Sequential with dependency
a.pipe(Effect.flatMap((val) => processValue(val)));

// Map success value
Effect.map(effect, (a) => a.toString());

// Tap (side effect without changing value)
Effect.tap(effect, (a) => Effect.logDebug(a));

// Conditional
Effect.if(condition, {
  onTrue: () => effectA,
  onFalse: () => effectB
});
```

## Cause

Errors are wrapped in `Cause` which tracks the full failure chain:

```ts
import { Cause } from 'effect';

// Inspect cause
Effect.catchCause(effect, (cause) => {
  if (Cause.isFailure(cause)) { /* expected error */ }
  if (Cause.isDefect(cause)) { /* unexpected exception */ }
});

// Squash cause to single error
Effect.squash(effect);
```

## Runtime

```ts
import { Effect, Runtime } from 'effect';

// Get default runtime
const runtime = yield* Runtime.runtime();

// Run Effect (returns Promise)
const result = await Effect.runPromise(effect);

// Run with exit (success or failure)
const exit = await Effect.runPromiseExit(effect);

// In Remix loaders/actions, prefer Effect.runPromise
```

## Logging

```ts
Effect.logInfo("User created", { userId });
Effect.logDebug("Processing", { step });
Effect.logError("Failed", { error });
Effect.logWarning("Deprecated API used");
```

## What to Avoid

- **Don't** use `Effect.try` without `catch` mapping — errors become `unknown`
- **Don't** use `Effect.never` unless you mean it (blocks forever)
- **Don't** mix `Promise` and `Effect` without explicit conversion
- **Don't** use v4 APIs like `Effect.mapBoth` — use `Effect.mapError` + `Effect.map` separately in v3
- **Don't** catch errors with generic `catchAll` — preserve error types
