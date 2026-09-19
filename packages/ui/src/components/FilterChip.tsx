import { X } from "lucide-react";

import { cn } from "../lib/utils";

export interface FilterChipProps {
  className?: string;
  label: string;
  onRemove: () => void;
}

/**
 * Removable "active filter" chip. The remove control is a real button with an
 * accessible name so keyboard and screen-reader users can clear one facet.
 */
export function FilterChip({ className, label, onRemove }: FilterChipProps) {
  return (
    <span
      className={cn(
        "inline-flex h-7 items-center gap-1 rounded-full border border-brand/40 bg-brand/10 pl-2.5 pr-1 text-xs font-semibold text-content-primary",
        className
      )}
    >
      {label}
      <button
        aria-label={`Remove ${label}`}
        className="inline-flex h-5 w-5 items-center justify-center rounded-full text-content-secondary transition-colors hover:bg-brand/20 hover:text-content-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={onRemove}
        type="button"
      >
        <X className="h-3 w-3" />
      </button>
    </span>
  );
}
