# Effect + Remix Integration

> **Target:** Effect 3.21.2 + Remix 2.17.4/3.0.0-beta.0

## Running Effect in Loaders

The standard pattern: build an Effect pipeline, run it with `Effect.runPromise`, return the result.

```tsx
import { json, type LoaderFunctionArgs } from "@remix-run/node";
import { Effect } from 'effect';

// Define your Effect
const loadScenarios = Effect.gen(function* () {
  const db = yield* Database;
  const scenarios = yield* db.findAll();
  return scenarios;
});

// In the loader
export async function loader({ request }: LoaderFunctionArgs) {
  const scenarios = await loadScenarios.pipe(
    Effect.provide(createRequestLayer(request)),
    Effect.runPromise
  );
  return json({ scenarios });
}
```

## Running Effect in Actions

Same pattern for mutations:

```tsx
import { json, redirect, type ActionFunctionArgs } from "@remix-run/node";
import { Effect, Schema } from 'effect';

const CreateScenarioSchema = Schema.Struct({
  name: Schema.String.pipe(Schema.minLength(1))
});

const createScenario = (raw: unknown) =>
  Effect.gen(function* () {
    const data = yield* Schema.decodeUnknown(CreateScenarioSchema)(raw);
    const db = yield* Database;
    const scenario = yield* db.create(data);
    return scenario;
  });

export async function action({ request }: ActionFunctionArgs) {
  const formData = await request.formData();
  const raw = Object.fromEntries(formData.entries());

  const result = await createScenario(raw).pipe(
    Effect.provide(createRequestLayer(request)),
    Effect.runPromiseExit
  );

  if (result._tag === "Failure") {
    return json({ error: "Failed to create scenario" }, { status: 400 });
  }

  return redirect(`/scenarios/${result.value.id}`);
}
```

## Error-to-HTTP-Response Conversion

Map Effect errors to Remix responses:

```tsx
import { json, type LoaderFunctionArgs } from "@remix-run/node";
import { Effect } from 'effect';

// Define error types
class NotFoundError { readonly _tag = "NotFoundError"; }
class ValidationError { readonly _tag = "ValidationError"; }

const loadScenario = (id: string) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const scenario = yield* db.findById(id);
    if (!scenario) return yield* new NotFoundError();
    return scenario;
  });

export async function loader({ params }: LoaderFunctionArgs) {
  const result = await loadScenario(params.id).pipe(
    Effect.catchTags({
      NotFoundError: () => Effect.fail({ status: 404, body: "Not found" }),
      ValidationError: (e) => Effect.fail({ status: 400, body: e.message })
    }),
    Effect.provide(createRequestLayer(request)),
    Effect.runPromiseExit
  );

  if (result._tag === "Failure") {
    return json({ error: result.cause }, { status: result.cause.status });
  }

  return json({ scenario: result.value });
}
```

## Request-Scoped Layers

Create a fresh layer per request for tenant isolation:

```tsx
function createRequestLayer(request: Request): Layer.Layer<Database | Config, never, never> {
  const tenantId = request.headers.get("x-tenant-id") || "default";

  return Layer.mergeAll(
    Layer.effect(
      Database,
      Effect.sync(() => createDbClient(tenantId))
    ),
    Layer.succeed(Config, { tenantId })
  );
}

// Usage in loader
export async function loader({ request }: LoaderFunctionArgs) {
  return Effect.gen(function* () {
    const db = yield* Database;
    const data = yield* db.findAll();
    return json({ data });
  }).pipe(
    Effect.provide(createRequestLayer(request)),
    Effect.runPromise
  );
}
```

## Error Boundaries with Effect

Propagate Effect error types to Remix error boundaries:

```tsx
export function ErrorBoundary() {
  const error = useRouteError();

  // Check for Effect error patterns
  if (error.status === 404) {
    return <NotFound />;
  }

  if (error.status === 400) {
    return <ValidationError message={error.message} />;
  }

  return <ServerError />;
}
```

## Form Validation with Effect Schema

```tsx
import * as Schema from 'effect/Schema';
import { Effect } from 'effect';
import { json, redirect, type ActionFunctionArgs } from "@remix-run/node";

const LoginSchema = Schema.Struct({
  email: Schema.String.pipe(Schema.pattern(/^[^\s@]+@[^\s@]+\.[^\s@]+$/)),
  password: Schema.String.pipe(Schema.minLength(8))
});

export async function action({ request }: ActionFunctionArgs) {
  const formData = await request.formData();
  const raw = Object.fromEntries(formData.entries());

  const result = await Schema.decodeUnknown(LoginSchema)(raw).pipe(
    Effect.flatMap((credentials) => authenticate(credentials)),
    Effect.provide(AuthLayer),
    Effect.runPromiseExit
  );

  if (result._tag === "Failure") {
    return json({ error: "Invalid credentials" }, { status: 401 });
  }

  return redirect("/dashboard");
}
```

## What to Avoid

- **Don't** run Effect without providing required Layers — will fail at runtime
- **Don't** use `Effect.runSync` in Remix — use `Effect.runPromise` for async
- **Don't** catch Effect errors with generic `try/catch` — use `catchTags` or `runPromiseExit`
- **Don't** create Layers inside loaders — create them as reusable functions
- **Don't** mix Effect error types with plain `Error` — keep them explicit
- **Don't** forget to provide Layers — the `R` in `Effect<A, E, R>` must be satisfied
