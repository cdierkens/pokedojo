
import { cn } from "../lib/utils";

export interface ResultCountProps {
  className?: string;
  shown: number;
  total: number;
}

/**
 * Live-region result summary: "Top 20 of 57 cards" when truncated, "4 cards"
 * when everything is shown.
 */
export function ResultCount({ className, shown, total }: ResultCountProps) {
  const noun = total === 1 ? "card" : "cards";
  const text = shown < total ? `Top ${shown} of ${total} ${noun}` : `${total} ${noun}`;
  return (
    <p aria-live="polite" className={cn("text-sm text-content-secondary", className)} role="status">
      {text}
    </p>
  );
}
