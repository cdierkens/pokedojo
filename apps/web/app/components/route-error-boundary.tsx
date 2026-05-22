import { ArrowLeft } from "lucide-react";
import { isRouteErrorResponse, Link, useRouteError } from "react-router";

interface RouteErrorBoundaryProps {
  /** Route name for contextual messaging */
  backTo?: { href: string; label: string };
}

/**
 * Reusable route-level ErrorBoundary. Each route exports this so errors
 * are isolated to the failing route — the rest of the app stays alive.
 */
export function RouteErrorBoundary({ backTo = { href: "/", label: "Back to home" } }: RouteErrorBoundaryProps) {
  const error = useRouteError();

  let title = "Something went wrong";
  let message = "An unexpected error occurred. Please try again.";
  let status = 500;

  if (isRouteErrorResponse(error)) {
    status = error.status;
    switch (status) {
      case 404:
        title = "Not found";
        message = "The page you're looking for doesn't exist or has been moved.";
        break;
      case 503:
        title = "Service unavailable";
        message = "We're having trouble connecting to our database. Please try again in a moment.";
        break;
      default:
        title = `Error ${status}`;
        message = error.statusText || message;
    }
  }

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center px-6 text-center">
      <p className="text-6xl font-bold text-brand">{status}</p>
      <h1 className="mt-4 text-2xl font-bold">{title}</h1>
      <p className="mt-2 text-content-subtle">{message}</p>
      <Link
        className="mt-6 inline-flex items-center gap-2 text-brand hover:underline"
        to={backTo.href}
      >
        <ArrowLeft className="h-4 w-4" />
        {backTo.label}
      </Link>
    </div>
  );
}
