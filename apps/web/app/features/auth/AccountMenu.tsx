import { Skeleton } from "@pokedojo/ui";
import { Link } from "react-router";

import { useAuth } from "./useAuth";

interface AccountMenuProps {
  onClick?: () => void;
}

/**
 * Compact global account control. Loading shows a small skeleton (never a
 * page spinner); anonymous shows a "Sign in" link; signed-in shows the email.
 * All flows live on /account.
 */
export function AccountMenu({ onClick }: AccountMenuProps) {
  const { status, user } = useAuth();

  if (status === "loading") {
    return <Skeleton className="h-8 w-20" />;
  }

  const label = status === "anonymous" ? "Sign in" : (user?.email ?? "Account");

  return (
    <Link
      className="inline-block max-w-48 truncate text-sm font-medium text-content-subtle hover:text-foreground transition-colors"
      onClick={onClick}
      to="/account"
    >
      {label}
    </Link>
  );
}
