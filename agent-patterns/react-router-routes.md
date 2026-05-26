# React Router v7 Route Conventions

> **Target:** `react-router` 7.15.1 + `@react-router/fs-routes` 7.15.1  
> **Note:** This project migrated from Remix. All imports come from `"react-router"` — never use `@remix-run/*`.

## File-Based Routing

Routes are configured in `app/routes.ts` using `@react-router/fs-routes`:

```ts
import { type RouteConfig } from "@react-router/dev/routes";
import { flatRoutes } from "@react-router/fs-routes";

export default flatRoutes() satisfies RouteConfig;
```

Route files live in `app/routes/`:

```
app/routes/
├── _index.tsx              → /
├── about.tsx               → /about
├── articles.$slug.tsx      → /articles/:slug
├── toolbelt.tsx            → /toolbelt (layout)
├── toolbelt.deck-check.tsx → /toolbelt/deck-check
└── $.tsx                   → catch-all (404)
```

## Route File Structure

```tsx
import type { LoaderFunctionArgs, ActionFunctionArgs } from "react-router";
import { useLoaderData, useRouteError, isRouteErrorResponse } from "react-router";

// Loader: server-side data fetching
export async function loader({ request, params }: LoaderFunctionArgs) {
  const data = await fetchData(params.id);
  return { data };
}

// Action: handles form submissions/mutations
export async function action({ request }: ActionFunctionArgs) {
  const formData = await request.formData();
  await mutateData(formData);
  return { success: true };
}

// Component: renders the route
export default function UserRoute() {
  const { data } = useLoaderData<typeof loader>();
  return <div>{data.name}</div>;
}

// Error boundary: catches loader/action errors
export function ErrorBoundary() {
  const error = useRouteError();
  if (isRouteErrorResponse(error)) {
    return <div>Error {error.status}: {error.statusText}</div>;
  }
  return <div>Unexpected error</div>;
}
```

## Nested Routes & Layouts

```tsx
// app/routes/toolbelt.tsx (layout route)
import { Outlet } from "react-router";

export default function ToolbeltLayout() {
  return (
    <div>
      <Sidebar />
      <main>
        <Outlet />
      </main>
    </div>
  );
}

// app/routes/toolbelt._index.tsx → /toolbelt
// app/routes/toolbelt.deck-check.tsx → /toolbelt/deck-check
```

## Pathless Routes

Prefix with underscore to group routes without adding URL segment:

```
app/routes/
├── _auth.login.tsx      → /login
├── _auth.register.tsx   → /register
└── _auth.tsx            → layout for auth routes (no URL segment)
```

## Route Module Exports

| Export | Purpose |
|--------|---------|
| `default` | Route component (required) |
| `loader` | Server-side data fetching |
| `action` | Handle mutations (POST/PUT/DELETE) |
| `ErrorBoundary` | Catch loader/action/component errors |
| `headers` | Customize response headers |
| `meta` | SEO meta tags |
| `links` | CSS/rel links |

## Meta Tags

```tsx
import type { MetaFunction } from "react-router";

export const meta: MetaFunction<typeof loader> = ({ data }) => {
  return [
    { title: data?.title ?? "PokeDojo" },
    { name: "description", content: "Pokemon TCG training platform" },
    { property: "og:title", content: data?.title }
  ];
};
```

## Links (CSS/Assets)

```tsx
import type { LinksFunction } from "react-router";

export const links: LinksFunction = () => [
  { rel: "stylesheet", href: "/styles/route-specific.css" },
  { rel: "icon", href: "/favicon.ico" }
];
```

## Headers

```tsx
import type { HeadersFunction } from "react-router";

export const headers: HeadersFunction = () => ({
  "Cache-Control": "public, max-age=300",
  "X-Frame-Options": "DENY"
});
```

## What to Avoid

- **Don't** use `@remix-run/*` imports — use `"react-router"` directly
- **Don't** use `json()` helper — return plain objects from loaders/actions (deprecated in v7)
- **Don't** use `getServerSideProps` or `getStaticProps` — those are Next.js patterns
- **Don't** fetch data in `useEffect` — use loaders
- **Don't** mutate data in loaders — use actions
- **Don't** use `CatchBoundary` — unified into `ErrorBoundary` with `isRouteErrorResponse`
