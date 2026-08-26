import { Skeleton } from "@pokedojo/ui";
import { Link } from "react-router";

import { useAuth } from "./useAuth";

/**
 * Compact global account control. Loading shows a small skeleton (never a
 * page spinner); anonymous shows a "Sign in" link; signed-in shows the email.
 * All flows live on /account.
 */
export function AccountMenu() {
  const { status, user } = useAuth();

  if (status === "loading") {
    return <Skeleton className="h-8 w-20" />;
  }

  const label = status === "anonymous" ? "Sign in" : (user?.email ?? "Account");

  return (
    <Link
      className="text-sm font-medium text-content-subtle hover:text-foreground transition-colors"
      to="/account"
    >
      {label}
    </Link>
  );
}
