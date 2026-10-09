import { Loader2 } from "lucide-react";

import { cn } from "../lib/utils";

export interface SpinnerProps {
  /** Accessible label. Defaults to "Loading"; pass "" when adjacent text already says it. */
  label?: string;
  size?: "md" | "sm";
}

const SIZES = {
  md: "h-5 w-5",
  sm: "h-4 w-4",
} as const;

/**
 * An inline busy indicator for work happening inside a panel. `PageSpinner` is
 * for whole-page waits; this is for a spinner that sits beside a line of text.
 */
export function Spinner({ label = "Loading", size = "md" }: SpinnerProps) {
  const icon = <Loader2 aria-hidden className={cn("animate-spin text-content-subtle", SIZES[size])} />;
  // An empty `role="status"` would be a second, silent live region next to
  // whatever text the caller renders beside it. Callers that already announce
  // their own busy state pass "" and get the icon alone.
  if (label === "") {
    return <span className="inline-flex items-center">{icon}</span>;
  }
  return (
    <span className="inline-flex items-center" role="status">
      {icon}
      <span className="sr-only">{label}</span>
    </span>
  );
}
