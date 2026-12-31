import type { LoaderFunctionArgs } from "react-router";

import "@pokedojo/ui/src/globals.css";
import { BrandLogo, Button, NavigationProgressBar } from "@pokedojo/ui";
import { Menu, X } from "lucide-react";
import { useEffect, useState } from "react";
import { isRouteErrorResponse, Link, Links, Meta, NavLink, Outlet, Scripts, ScrollRestoration, useNavigation, useRouteError, useRouteLoaderData } from "react-router";

import type { NavItem } from "~/lib/feature-flags.server";

import { AccountMenu } from "~/features/auth/AccountMenu";
import { getVisibleNavItems, isDevContext } from "~/lib/feature-flags.server";
import { NotificationArea, NotificationProvider } from "~/lib/notify";
import { siteLinks } from "~/lib/site-links";

import "./tailwind.css";

export default function App() {
  return <Outlet />;
}

/**
 * React Router streams per-request hydration scripts inline and the app emits
 * JSON-LD script blocks, so script-src keeps a documented 'unsafe-inline'
 * allowance rather than breaking hydration. Analytics is explicitly allowlisted
 * and object/base/frame/form origins are restricted.
 */
export function contentSecurityPolicy(): string {
  const connectSrc = [
    "'self'",
    "https://analytics.dierkens.dev",
    "https://identitytoolkit.googleapis.com",
    "https://securetoken.googleapis.com",
    ...(process.env.NODE_ENV === "production" ? [] : ["http://127.0.0.1:9099"]),
  ];
  return [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'self'",
    "form-action 'self'",
    "script-src 'self' 'unsafe-inline' https://analytics.dierkens.dev",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https://storage.googleapis.com https://assets.tcgdex.net",
    "font-src 'self'",
    `connect-src ${connectSrc.join(" ")}`,
    "frame-src https://www.youtube-nocookie.com",
    "manifest-src 'self'",
    "worker-src 'self'",
  ].join("; ");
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
    "Content-Security-Policy": contentSecurityPolicy(),
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains; preload",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "SAMEORIGIN",
  };
}

// Most navigations on this app resolve well under this window, so delay
// showing the bar to avoid flashing it on fast, already-snappy transitions —
// only genuinely slow navigations should surface the indicator.
const NAV_PROGRESS_SHOW_DELAY_MS = 150;

export function FeedbackLink({ onClick }: { onClick?: () => void }) {
  return (
    <a
      className="text-content-subtle hover:text-foreground transition-colors"
      data-umami-event="feedback-click"
      href="https://feedback.pokedojo.pro"
      onClick={onClick}
      rel="noopener noreferrer"
      target="_blank"
    >
      Feedback
    </a>
  );
}

export function Layout({ children }: { children: React.ReactNode }) {
  const navigation = useNavigation();
  const isNavigating = navigation.state !== "idle";
  const [showProgress, setShowProgress] = useState(false);

  useEffect(() => {
    if (!isNavigating) {
      setShowProgress(false);
      return;
    }
    const timer = setTimeout(() => setShowProgress(true), NAV_PROGRESS_SHOW_DELAY_MS);
    return () => clearTimeout(timer);
  }, [isNavigating]);

  return (
    <html className="dark" lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta content="width=device-width, initial-scale=1" name="viewport" />
        <meta content="#001228" name="theme-color" />
        <Meta />
        <Links />
        <script
          data-domains="pokedojo.pro"
          data-errors="true"
          data-exclude-search="true"
          data-performance="true"
          data-website-id="5dacd898-1c17-4824-b421-5bd7447fd305"
          defer
          src="https://analytics.dierkens.dev/script.js"
        />
      </head>
      <body className="bg-background text-foreground antialiased min-h-screen flex flex-col">
        <NotificationProvider>
          <NavigationProgressBar active={showProgress} className="top-16" />
          <a
            className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-md focus:bg-brand focus:px-4 focus:py-2 focus:font-semibold focus:text-brand-foreground"
            href="#main-content"
          >
            Skip to content
          </a>
          <header className="border-b border-border/50 bg-background/50 backdrop-blur-md sticky top-0 z-50">
            <nav className="container mx-auto px-6 h-16 flex items-center justify-between">
              <NavLink className="text-xl tracking-tighter" to="/">
                <BrandLogo />
              </NavLink>
              <div className="hidden gap-8 items-center text-sm font-medium md:flex">
                <NavItems />
                <FeedbackLink />
                <AccountMenu />
              </div>
              <MobileNav />
            </nav>
          </header>
          <main className="flex-grow" id="main-content">
            {children}
          </main>
          <footer className="border-t border-border/30 py-12 bg-surface-sunken/50">
            <div className="container mx-auto px-6 flex flex-col items-center gap-2 text-center text-content-subtle text-sm">
              <p>© {new Date().getFullYear()} PokeDojo. Master every matchup.</p>
              <div className="flex items-center gap-4">
                <ReleaseNotesLink />
                <PrivacyLink />
              </div>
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
  return siteLinks();
}

export async function loader({ request }: LoaderFunctionArgs) {
  const isDev = isDevContext(request);
  const navItems = await getVisibleNavItems(request);
  return { isDev, navItems };
}

export function meta({ loaderData }: { loaderData: { isDev: boolean } }) {
  const tags: Record<string, string>[] = [
    { title: "PokeDojo — Master Every Matchup." },
  ];
  if (loaderData?.isDev) {
    tags.push({ content: "noindex, nofollow", name: "robots" });
  }
  return tags;
}

export function PrivacyLink() {
  return (
    <Link
      className="text-content-subtle hover:text-foreground transition-colors"
      to="/privacy"
    >
      Privacy
    </Link>
  );
}

export function ReleaseNotesLink() {
  return (
    <Link
      className="text-content-subtle hover:text-foreground transition-colors"
      to="/release-notes"
    >
      Release notes
    </Link>
  );
}

// Root data (isDev flag, navItems) is derived from hostname/env and in-memory
// feature flags — constant for the lifetime of a deployment, so it never
// needs to re-run on client-side navigation. Revisit if root loader data
// ever becomes per-user or per-session.
export function shouldRevalidate() {
  return false;
}

function MobileNav() {
  const [open, setOpen] = useState(false);
  const data = useRouteLoaderData<typeof loader>("root");
  const navItems: NavItem[] = data?.navItems ?? [];
  return (
    <div className="md:hidden">
      <Button
        aria-expanded={open}
        aria-label={open ? "Close navigation" : "Open navigation"}
        onClick={() => setOpen((v) => !v)}
        size="sm"
        type="button"
        variant="ghost"
      >
        {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
      </Button>
      {open ? (
        <div className="absolute inset-x-0 top-16 border-b border-border/50 bg-background px-6 py-4">
          <nav className="flex flex-col gap-4">
            {navItems.map((item) => (
              <NavLink
                className={({ isActive }) =>
                  isActive ? "text-brand font-semibold" : "text-content-subtle hover:text-foreground transition-colors"
                }
                key={item.to}
                onClick={() => setOpen(false)}
                to={item.to}
              >
                {item.label}
              </NavLink>
            ))}
            <FeedbackLink onClick={() => setOpen(false)} />
            <AccountMenu onClick={() => setOpen(false)} />
          </nav>
        </div>
      ) : null}
    </div>
  );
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
