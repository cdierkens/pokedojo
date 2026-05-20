# Remix Data Loading

> **Target:** `@remix-run/*` 2.17.4 + `remix` 3.0.0-beta.0  
> **Note:** Single-fetch is NOT enabled in this project. `vite.config.ts` does not set `future.v3_singleFetch`. All loaders use standard v2 behavior.

## Loader Pattern (v2 — current)

Each route's loader runs independently. No single-fetch consolidation.

```tsx
import { json, type LoaderFunctionArgs } from "@remix-run/node";
import { useLoaderData } from "@remix-run/react";

export async function loader({ request, params }: LoaderFunctionArgs) {
  const data = await getScenario(params.id);
  return json({ data });
}

export default function ScenarioRoute() {
  const { data } = useLoaderData<typeof loader>();
  return <ScenarioView scenario={data} />;
}
```

## Client Loader (Hydration)

`clientLoader` runs on the client during navigation and hydration:

```tsx
import { json, type ClientLoaderFunctionArgs } from "@remix-run/react";

export async function clientLoader({ request, params, serverLoader }: ClientLoaderFunctionArgs) {
  // Call server loader first
  const serverData = await serverLoader();

  // Optionally transform or cache
  return {
    ...serverData,
    clientTimestamp: Date.now()
  };
}

// Opt into client loader
clientLoader.hydrate = true as const;
```

## Client Action

`clientAction` runs on the client for form submissions:

```tsx
import { type ClientActionFunctionArgs } from "@remix-run/react";

export async function clientAction({ request, serverAction }: ClientActionFunctionArgs) {
  const formData = await request.formData();

  // Client-side validation
  if (!formData.get("name")) {
    throw new Response("Name is required", { status: 400 });
  }

  // Call server action
  return serverAction();
}
```

## Data Loading Strategies

### Parallel Loading

```tsx
// Load multiple resources in parallel
export async function loader({ params }: LoaderFunctionArgs) {
  const [scenarios, gyms] = await Promise.all([
    getScenarios(),
    getGyms()
  ]);
  return json({ scenarios, gyms });
}
```

### Conditional Loading

```tsx
export async function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const filter = url.searchParams.get("filter");

  const data = filter
    ? await getFilteredScenarios(filter)
    : await getAllScenarios();

  return json({ data });
}
```

### Pagination

```tsx
export async function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const page = parseInt(url.searchParams.get("page") || "1", 10);
  const limit = 20;

  const { items, total } = await getScenarios({ page, limit });
  return json({ items, total, page, hasNext: page * limit < total });
}
```

## Caching

```tsx
export async function loader({ request }: LoaderFunctionArgs) {
  const data = await getScenario(id);

  return json(data, {
    headers: {
      "Cache-Control": "public, max-age=60, s-maxage=300"
    }
  });
}
```

## Error Responses

```tsx
import { json, type LoaderFunctionArgs } from "@remix-run/node";

export async function loader({ params }: LoaderFunctionArgs) {
  const scenario = await getScenario(params.id);

  if (!scenario) {
    throw new Response("Not Found", { status: 404 });
  }

  return json({ scenario });
}

// In ErrorBoundary
export function ErrorBoundary() {
  const error = useRouteError();

  if (error.status === 404) {
    return <NotFound />;
  }

  return <ServerError message={error.message} />;
}
```

## Single-Fetch Status

Single-fetch is **NOT enabled** in this project (`vite.config.ts` has no `future.v3_singleFetch` flag).

- `clientLoader` and `clientAction` ARE available in `@remix-run/react` 2.17.4
- To enable single-fetch: add `future: { v3_singleFetch: true }` to remix() plugin in vite.config.ts
- Test thoroughly before enabling — it changes how all loaders are called

## What to Avoid

- **Don't** use `useFetcher` for initial page load — use loaders
- **Don't** fetch in `useEffect` — use `clientLoader` for client-side fetching
- **Don't** assume single-fetch is stable — it's beta
- **Don't** mix v1 `loader` patterns with v3 `clientLoader` without understanding the difference
- **Don't** cache sensitive data without proper `Cache-Control` headers
