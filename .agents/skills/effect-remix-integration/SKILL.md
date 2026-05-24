---
name: effect-remix-integration
description: Use when wiring Effect 3.21.2 into Remix server functions with explicit error handling and Layer-based DI
---

# Effect + Remix Integration

Wiring Effect 3.21.2 into Remix server functions with explicit error handling and Layer-based DI.

## When to activate

- Creating loaders/actions that run Effect programs
- Converting Effect errors to HTTP responses
- Building request-scoped services for Remix
- Integrating `@effect/schema` validation with Remix forms

## Version Context

- **Effect:** 3.21.2 (NOT v4)
- **Remix:** `@remix-run/*` 2.17.4 + `remix` 3.0.0-beta.0

## Reference Files

- `agent-patterns/effect-remix-integration.md` — Complete integration patterns
- `agent-patterns/effect-core.md` — Effect core patterns
- `agent-patterns/effect-layers.md` — Layer/DI patterns
- `agent-patterns/effect-schema.md` — Schema validation patterns
- `docs/agents/version-baseline.md` — Exact installed versions

## Quick Reference

### Loader with Effect
```tsx
export async function loader({ request }: LoaderFunctionArgs) {
  const result = await myEffect.pipe(
    Effect.provide(createRequestLayer(request)),
    Effect.runPromise
  );
  return json({ data: result });
}
```

### Action with Effect Schema
```tsx
export async function action({ request }: ActionFunctionArgs) {
  const formData = await request.formData();
  const raw = Object.fromEntries(formData.entries());

  const result = await Schema.decodeUnknown(MySchema)(raw).pipe(
    Effect.flatMap(processData),
    Effect.provide(AppLayer),
    Effect.runPromiseExit
  );

  if (result._tag === "Failure") {
    return json({ error: "Validation failed" }, { status: 400 });
  }

  return redirect("/success");
}
```

### Error-to-HTTP Response
```tsx
Effect.catchTags({
  NotFoundError: () => Effect.fail({ status: 404, body: "Not found" }),
  ValidationError: (e) => Effect.fail({ status: 400, body: e.message })
})
```

## SDLC Alignment

All Effect-Remix integration work must follow the PokeDojo SDLC:
1. **PRD:** Define the feature's requirements
2. **Issues:** Break into vertical slices
3. **Spec:** Define Effect types, error types, Layer structure
4. **Implement:** Write tests, then implement

## Domain Context

Read `CONTEXT.md` for domain language:
- **Gym:** Learning module within The Lab
- **Jump Start:** Onboarding path using interactive Scenarios
- **The Oracle:** Ingest/data processing engine
- **The Lab:** Training hub (Remix + XState)

## What to Avoid

- Don't run Effect without providing required Layers
- Don't use `Effect.runSync` in Remix — use `Effect.runPromise`
- Don't catch Effect errors with generic `try/catch`
- Don't create Layers inside loaders — create reusable functions
- Don't mix Effect error types with plain `Error`
