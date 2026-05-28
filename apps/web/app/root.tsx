import type { LoaderFunctionArgs } from "react-router";

import "@pokedojo/ui/src/globals.css";
import { isRouteErrorResponse, Links, Meta, NavLink, Outlet, Scripts, ScrollRestoration, useRouteError } from "react-router";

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
        <header className="border-b border-border/50 bg-background/50 backdrop-blur-md sticky top-0 z-50">
          <nav className="container mx-auto px-6 h-16 flex items-center justify-between">
            <NavLink className="text-xl font-bold tracking-tighter flex items-center gap-2" to="/">
              <span className="text-brand">Poke</span>Dojo
            </NavLink>
            <div className="flex gap-8 items-center text-sm font-medium">
              <NavLink 
                className={({ isActive }) => isActive ? "text-brand" : "text-content-subtle hover:text-foreground transition-colors"} 
                to="/academy"
              >
                Academy
              </NavLink>
              <NavLink 
                className={({ isActive }) => isActive ? "text-brand" : "text-content-subtle hover:text-foreground transition-colors"} 
                to="/gyms"
              >
                Dojo
              </NavLink>
              <NavLink 
                className={({ isActive }) => isActive ? "text-brand" : "text-content-subtle hover:text-foreground transition-colors"} 
                to="/glossary"
              >
                Glossary
              </NavLink>
              <NavLink 
                className={({ isActive }) => isActive ? "text-brand" : "text-content-subtle hover:text-foreground transition-colors"} 
                to="/articles"
              >
                Articles
              </NavLink>
              <NavLink 
                className={({ isActive }) => isActive ? "text-brand" : "text-content-subtle hover:text-foreground transition-colors"} 
                to="/newsletter"
              >
                Newsletter
              </NavLink>
              <NavLink 
                className={({ isActive }) => isActive ? "text-brand" : "text-content-subtle hover:text-foreground transition-colors"} 
                to="/toolbelt"
              >
                Toolbelt
              </NavLink>
            </div>
          </nav>
        </header>
        <main className="flex-grow">
          {children}
        </main>
        <footer className="border-t border-border/30 py-12 bg-surface-sunken/50">
          <div className="container mx-auto px-6 text-center text-content-subtle text-sm">
            <p>© {new Date().getFullYear()} PokeDojo. Train the logic. Master the game.</p>
          </div>
        </footer>
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  return { isDev: url.hostname.startsWith("dev.") || url.hostname === "localhost" };
}

export function meta({ data }: { data: { isDev: boolean } }) {
  const tags: Record<string, string>[] = [
    { title: "PokeDojo — Train the Logic. Master the Game." },
  ];
  if (data?.isDev) {
    tags.push({ content: "noindex, nofollow", name: "robots" });
  }
  return tags;
}
