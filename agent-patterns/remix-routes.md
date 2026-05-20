# Remix Route Conventions

> **Target:** `@remix-run/*` 2.17.4  
> **Note:** `remix` 3.0.0-beta.0 is installed but is a separate utility library, NOT "Remix v3". All route/data loading uses `@remix-run/*` 2.17.4.

## File-Based Routing

Routes are defined by file structure in `app/routes/`:

```
app/routes/
├── _index.tsx              → /
├── about.tsx               → /about
├── users/
│   ├── _index.tsx          → /users
│   ├── $userId.tsx         → /users/:userId
│   └── new.tsx             → /users/new
└── $.tsx                   → catch-all (404)
```

## Route File Structure

```tsx
import { json, type LoaderFunctionArgs, type ActionFunctionArgs } from "@remix-run/node";
import { useLoaderData } from "@remix-run/react";

// Loader: server-side data fetching
export async function loader({ request, params }: LoaderFunctionArgs) {
  const data = await fetchData(params.id);
  return json({ data });
}

// Action: handles form submissions/mutations
export async function action({ request, params }: ActionFunctionArgs) {
  const formData = await request.formData();
  await mutateData(formData);
  return json({ success: true });
}

// Component: renders the route
export default function UserRoute() {
  const { data } = useLoaderData<typeof loader>();
  return <div>{data.name}</div>;
}

// Error boundary: catches loader/action errors
export function ErrorBoundary() {
  const error = useRouteError();
  return <div>Error: {error.message}</div>;
}
```

## Nested Routes & Layouts

```tsx
// app/routes/dashboard.tsx (layout route)
import { Outlet } from "@remix-run/react";

export default function DashboardLayout() {
  return (
    <div>
      <Sidebar />
      <main>
        <Outlet /> {/* Child routes render here */}
      </main>
    </div>
  );
}

// app/routes/dashboard._index.tsx
export default function DashboardIndex() {
  return <div>Welcome to dashboard</div>;
}

// app/routes/dashboard.settings.tsx
export default function DashboardSettings() {
  return <div>Settings page</div>;
}
```

## Pathless Routes

Prefix with underscore to group routes without adding URL segment:

```
app/routes/
├── _auth/
│   ├── login.tsx      → /login
│   └── register.tsx   → /register
└── _auth.tsx          → layout for auth routes
```

## Route Module Exports

| Export | Purpose |
|--------|---------|
| `default` | Route component (required) |
| `loader` | Server-side data fetching |
| `action` | Handle mutations (POST/PUT/DELETE) |
| `ErrorBoundary` | Catch loader/action/component errors |
| `CatchBoundary` | Catch HTTP errors (4xx, 5xx) |
| `headers` | Customize response headers |
| `meta` | SEO meta tags |
| `links` | CSS/rel links |

## Meta Tags

```tsx
import { type MetaFunction } from "@remix-run/node";

export const meta: MetaFunction<typeof loader> = ({ data, location }) => {
  return [
    { title: data?.title ?? "PokeDojo" },
    { name: "description", content: "Pokemon TCG training platform" },
    { property: "og:title", content: data?.title }
  ];
};
```

## Links (CSS/Assets)

```tsx
import { type LinksFunction } from "@remix-run/node";

export const links: LinksFunction = () => [
  { rel: "stylesheet", href: "/styles/route-specific.css" },
  { rel: "icon", href: "/favicon.ico" }
];
```

## Headers

```tsx
import { type HeadersFunction } from "@remix-run/node";

export const headers: HeadersFunction = ({ parentHeaders }) => {
  return {
    "Cache-Control": "public, max-age=300",
    "X-Frame-Options": "DENY"
  };
};
```

## What to Avoid

- **Don't** use Remix v1 `useRouteLoaderData` — use `useLoaderData<typeof loader>` in v2/v3
- **Don't** use `getServerSideProps` or `getStaticProps` — those are Next.js patterns
- **Don't** fetch data in `useEffect` — use loaders
- **Don't** mutate data in loaders — use actions
- **Don't** assume v3 stable API — `remix` 3.0.0-beta.0 may have incomplete features
