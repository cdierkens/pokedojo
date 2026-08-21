import { ChevronDown } from "lucide-react";
import React from "react";

import { cn } from "../lib/utils";

export type SelectProps = React.SelectHTMLAttributes<HTMLSelectElement>;

/**
 * Native `<select>` with a chevron affordance. Same complete control contract
 * as `Input`. Never hand-roll a raw `<select>`.
 */
export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ children, className, ...props }, ref) => {
    return (
      <div className="relative w-full">
        <select
          className={cn(
            "h-10 w-full appearance-none rounded-md border border-input bg-surface-raised px-3 py-2 pr-9 text-sm text-content-primary",
            "focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            "disabled:pointer-events-none disabled:opacity-50",
            className
          )}
          ref={ref}
          {...props}
        >
          {children}
        </select>
        <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-content-subtle" />
      </div>
    );
  }
);

Select.displayName = "Select";
