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
  return (
    <span className="inline-flex items-center" role="status">
      <Loader2 aria-hidden className={cn("animate-spin text-content-subtle", SIZES[size])} />
      <span className="sr-only">{label}</span>
    </span>
  );
}
