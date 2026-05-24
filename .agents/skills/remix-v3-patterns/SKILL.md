---
name: remix-v3-patterns
description: Use when creating or modifying Remix routes, loaders, actions, or forms with progressive enhancement
---

# Remix v3 Patterns

Remix routing, data loading, and form conventions for `@remix-run/*` 2.17.4 + `remix` 3.0.0-beta.0.

## When to activate

- Creating or modifying Remix routes
- Implementing loaders or actions
- Building forms with progressive enhancement
- Working with single-fetch or client loaders

## Version Context

**CRITICAL:** This project uses a mixed version state:
- `@remix-run/*`: 2.17.4 (stable)
- `remix`: 3.0.0-beta.0 (beta)

Do NOT assume full v3 stable API. Some v3 features may be incomplete or different from public v3 docs.

## Reference Files

- `agent-patterns/remix-routes.md` — Route conventions, file-based routing, nested routes
- `agent-patterns/remix-single-fetch.md` — Single-fetch, clientLoader, clientAction
- `agent-patterns/remix-forms.md` — Form patterns, actions, validation
- `docs/agents/version-baseline.md` — Exact installed versions

## Quick Reference

### Loader Pattern
```tsx
export async function loader({ request, params }: LoaderFunctionArgs) {
  const data = await fetchData(params.id);
  return json({ data });
}
```

### Action Pattern
```tsx
export async function action({ request }: ActionFunctionArgs) {
  const formData = await request.formData();
  await mutateData(formData);
  return redirect("/somewhere");
}
```

### Component Pattern
```tsx
export default function Route() {
  const { data } = useLoaderData<typeof loader>();
  return <div>{data.name}</div>;
}
```

## SDLC Alignment

All Remix work must follow the PokeDojo SDLC:
1. **PRD:** Define the route's purpose and user stories
2. **Issues:** Break into vertical slices
3. **Spec:** Define loader/action interfaces, data shapes, error handling
4. **Implement:** Write tests, then implement

## Domain Context

Read `CONTEXT.md` for domain language:
- **Gym:** Learning module within The Lab
- **Jump Start:** Onboarding path using interactive Scenarios
- **The Lab:** Training hub (Remix + XState)
- **The Depot:** E-commerce for Master Kits

## What to Avoid

- Don't use Remix v1 patterns
- Don't fetch data in `useEffect` — use loaders
- Don't assume v3 stable API — it's beta
- Don't use Next.js patterns
