# React Router v8 Data Loading

> **Target:** `react-router` 8.3.1  
> **Note:** `clientLoader` and `clientAction` are available in React Router (since v7). Single-fetch is the default behavior.

## Loader vs clientLoader

- **`loader`** — server-only data (Firestore via `@pokedojo/db`, filesystem MDX). Stripped from the client bundle.
- **`clientLoader`** — browser-only data (Firebase client SDK / `runWorkshop`). Add `clientLoader.hydrate = true` + `HydrateFallback` for pre-paint loading.
- **`shouldRevalidate`** — return `false` to keep a route's data across navigations (e.g. root loader). Single-fetch re-runs reused ancestor loaders by default, so add this to any loader whose data can't change mid-session.
- **`Cache-Control`** — wrap near-static loader returns with `data(payload, { headers: { "Cache-Control": "..." } })`.

## Loader Pattern

```tsx
import type { LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";

export async function loader({ request, params }: LoaderFunctionArgs) {
  const data = await getScenario(params.id);
  return { data };
}

export default function ScenarioRoute() {
  const { data } = useLoaderData<typeof loader>();
  return <ScenarioView scenario={data} />;
}
```

## Client Loader (Hydration)

`clientLoader` runs on the client during navigation:

```tsx
import type { ClientLoaderFunctionArgs } from "react-router";

export async function clientLoader({ params, serverLoader }: ClientLoaderFunctionArgs) {
  const serverData = await serverLoader();

  return {
    ...serverData,
    clientTimestamp: Date.now()
  };
}

clientLoader.hydrate = true as const;
```

## Client Action

`clientAction` runs on the client for form submissions:

```tsx
import type { ClientActionFunctionArgs } from "react-router";

export async function clientAction({ request, serverAction }: ClientActionFunctionArgs) {
  const formData = await request.formData();

  // Client-side validation
  if (!formData.get("name")) {
    throw new Response("Name is required", { status: 400 });
  }

  return serverAction();
}
```

## Data Loading Strategies

### Parallel Loading

```tsx
export async function loader({ params }: LoaderFunctionArgs) {
  const [scenarios, gyms] = await Promise.all([
    getScenarios(),
    getGyms()
  ]);
  return { scenarios, gyms };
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

  return { data };
}
```

### Pagination

```tsx
export async function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const page = parseInt(url.searchParams.get("page") || "1", 10);
  const limit = 20;

  const { items, total } = await getScenarios({ page, limit });
  return { items, total, page, hasNext: page * limit < total };
}
```

## Caching

```tsx
import type { HeadersFunction } from "react-router";

export const headers: HeadersFunction = () => ({
  "Cache-Control": "public, max-age=60, s-maxage=300"
});
```

## Error Responses

```tsx
import type { LoaderFunctionArgs } from "react-router";
import { useRouteError, isRouteErrorResponse } from "react-router";

export async function loader({ params }: LoaderFunctionArgs) {
  const scenario = await getScenario(params.id);

  if (!scenario) {
    throw new Response("Not Found", { status: 404 });
  }

  return { scenario };
}

export function ErrorBoundary() {
  const error = useRouteError();

  if (isRouteErrorResponse(error)) {
    if (error.status === 404) return <NotFound />;
    return <div>Error {error.status}</div>;
  }

  return <ServerError />;
}
```

## What to Avoid

- **Don't** use `json()` helper — return plain objects (deprecated in v7)
- **Don't** import from `@remix-run/*` — use `"react-router"`
- **Don't** fetch in `useEffect` — use `clientLoader` for client-side fetching
- **Don't** cache sensitive data without proper `Cache-Control` headers
- **Don't** use `useFetcher` for initial page load — use loaders
