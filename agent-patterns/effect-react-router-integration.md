# Effect + React Router v7 Integration

> **Target:** Effect 3.21.2 + `react-router` 7.15.1

## Running Effect in Loaders

Build an Effect pipeline, run it with `Effect.runPromise`, return the result:

```tsx
import type { LoaderFunctionArgs } from "react-router";
import { Effect } from 'effect';

const loadScenarios = Effect.gen(function* () {
  const db = yield* Database;
  const scenarios = yield* db.findAll();
  return scenarios;
});

export async function loader({ request }: LoaderFunctionArgs) {
  const scenarios = await loadScenarios.pipe(
    Effect.provide(createRequestLayer(request)),
    Effect.runPromise
  );
  return { scenarios };
}
```

## Running Effect in Actions

```tsx
import type { ActionFunctionArgs } from "react-router";
import { redirect } from "react-router";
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
    return { error: "Failed to create scenario" };
  }

  return redirect(`/scenarios/${result.value.id}`);
}
```

## Error-to-HTTP-Response Conversion

Map Effect errors to thrown Responses (caught by ErrorBoundary):

```tsx
import type { LoaderFunctionArgs } from "react-router";
import { Effect } from 'effect';

class NotFoundError extends Data.TaggedError("NotFoundError")<{ readonly id: string }> {}
class ValidationError extends Data.TaggedError("ValidationError")<{ readonly message: string }> {}

const loadScenario = (id: string) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const scenario = yield* db.findById(id);
    if (!scenario) return yield* new NotFoundError({ id });
    return scenario;
  });

export async function loader({ params }: LoaderFunctionArgs) {
  const scenario = await loadScenario(params.id!).pipe(
    Effect.catchTags({
      NotFoundError: () => Effect.fail(new Response("Not found", { status: 404 })),
      ValidationError: (e) => Effect.fail(new Response(e.message, { status: 400 }))
    }),
    Effect.provide(createRequestLayer()),
    Effect.runPromise
  );

  return { scenario };
}
```

## Request-Scoped Layers

Create a fresh layer per request for tenant isolation:

```tsx
import { Layer, Effect } from 'effect';

function createRequestLayer(request?: Request) {
  return Layer.mergeAll(
    Layer.effect(
      Database,
      Effect.sync(() => createDbClient())
    ),
    Layer.succeed(Config, { baseUrl: "..." })
  );
}

export async function loader({ request }: LoaderFunctionArgs) {
  return Effect.gen(function* () {
    const db = yield* Database;
    const data = yield* db.findAll();
    return { data };
  }).pipe(
    Effect.provide(createRequestLayer(request)),
    Effect.runPromise
  );
}
```

## Error Boundaries with Effect

```tsx
import { useRouteError, isRouteErrorResponse } from "react-router";

export function ErrorBoundary() {
  const error = useRouteError();

  if (isRouteErrorResponse(error)) {
    if (error.status === 404) return <NotFound />;
    if (error.status === 400) return <ValidationError message={error.data} />;
    return <div>Error {error.status}</div>;
  }

  return <ServerError />;
}
```

## Form Validation with Effect Schema

```tsx
import * as Schema from 'effect/Schema';
import { Effect } from 'effect';
import type { ActionFunctionArgs } from "react-router";
import { redirect } from "react-router";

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
    return { error: "Invalid credentials" };
  }

  return redirect("/dashboard");
}
```

## What to Avoid

- **Don't** run Effect without providing required Layers — will fail at runtime
- **Don't** use `Effect.runSync` in loaders/actions — use `Effect.runPromise`
- **Don't** catch Effect errors with generic `try/catch` — use `catchTags` or `runPromiseExit`
- **Don't** create Layers inside loaders — create reusable factory functions
- **Don't** mix Effect error types with plain `Error` — keep them typed
- **Don't** use `json()` — return plain objects (deprecated in v7)
- **Don't** import from `@remix-run/*` — use `"react-router"`

## Testable Action Programs

Keep React Router actions thin: parse the request/form at the route boundary, then
call an exported Effect program that accepts parsed input and requires services in
its `R` channel.

```ts
export const saveThing = (
  input: SaveThingInput,
): Effect.Effect<SaveThingResult, SaveThingError, ThingQueries | AuditLog> =>
  Effect.gen(function* () {
    const queries = yield* ThingQueries;
    return yield* queries.save(input);
  });

export async function action({ request }: ActionFunctionArgs) {
  const input = decodeForm(await request.formData());
  return runAction(
    saveThing(input).pipe(
      Effect.provide(ThingQueriesLive),
      Effect.provide(AuditLogLive),
    ),
    { spanName: "action.save-thing" },
  );
}
```

Test the exported program with `Layer.succeed` fakes for each service tag. This
covers action behavior without loading live Firestore clients, and the route keeps
all live Layer provisioning at the boundary.
