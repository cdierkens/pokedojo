import type { LoaderFunctionArgs } from "react-router";

import "@pokedojo/ui/src/globals.css";
import { BrandLogo } from "@pokedojo/ui";
import { isRouteErrorResponse, Links, Meta, NavLink, Outlet, Scripts, ScrollRestoration, useRouteError, useRouteLoaderData } from "react-router";

import type { NavItem } from "~/lib/feature-flags.server";

import { getVisibleNavItems } from "~/lib/feature-flags.server";
import { NotificationArea, NotificationProvider } from "~/lib/notify";

import "./tailwind.css";

export default function App() {
  return <Outlet />;
}

export function ErrorBoundary() {
  const error = useRouteError();

  let title = "Something went wrong";
  let message = "An unexpected error occurred. Please try again later.";
  let status = 500;

  if (isRouteErrorResponse(error)) {
    status = error.status;
    title = status === 404 ? "Page not found" : `Error ${status}`;
    message = status === 404
      ? "The page you're looking for doesn't exist or has been moved."
      : error.statusText || message;
  }

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center px-6 text-center">
      <p className="text-6xl font-bold text-brand">{status}</p>
      <h1 className="mt-4 text-2xl font-bold">{title}</h1>
      <p className="mt-2 text-content-subtle">{message}</p>
      <a className="mt-6 text-brand hover:underline" href="/">
        ← Back to home
      </a>
    </div>
  );
}

export function headers() {
  return {
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains; preload",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "SAMEORIGIN",
  };
}

export function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html className="dark" lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta content="width=device-width, initial-scale=1" name="viewport" />
        <Meta />
        <Links />
      </head>
      <body className="bg-background text-foreground antialiased min-h-screen flex flex-col">
        <NotificationProvider>
          <header className="border-b border-border/50 bg-background/50 backdrop-blur-md sticky top-0 z-50">
            <nav className="container mx-auto px-6 h-16 flex items-center justify-between">
              <NavLink className="text-xl tracking-tighter" to="/">
                <BrandLogo />
              </NavLink>
              <div className="flex gap-8 items-center text-sm font-medium">
                <NavItems />
              </div>
            </nav>
          </header>
          <main className="flex-grow">
            {children}
          </main>
          <footer className="border-t border-border/30 py-12 bg-surface-sunken/50">
            <div className="container mx-auto px-6 text-center text-content-subtle text-sm">
              <p>© {new Date().getFullYear()} PokeDojo. Master every matchup.</p>
            </div>
          </footer>
          <NotificationArea />
        </NotificationProvider>
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export function links() {
  return [
    { href: "/feed.xml", rel: "alternate", title: "PokeDojo RSS", type: "application/rss+xml" },
  ];
}

export async function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const isDev = url.hostname.startsWith("dev.") || url.hostname === "localhost";
  const navItems = await getVisibleNavItems(request);
  return { isDev, navItems };
}

export function meta({ data }: { data: { isDev: boolean } }) {
  const tags: Record<string, string>[] = [
    { title: "PokeDojo — Master Every Matchup." },
  ];
  if (data?.isDev) {
    tags.push({ content: "noindex, nofollow", name: "robots" });
  }
  return tags;
}

function NavItems() {
  const data = useRouteLoaderData<typeof loader>("root");
  const navItems: NavItem[] = data?.navItems ?? [];
  return (
    <>
      {navItems.map((item) => (
        <NavLink
          className={({ isActive }) => isActive ? "text-brand" : "text-content-subtle hover:text-foreground transition-colors"}
          key={item.to}
          to={item.to}
        >
          {item.label}
        </NavLink>
      ))}
    </>
  );
}
