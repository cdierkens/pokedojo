import { Check, Minus } from "lucide-react";
import React from "react";
import { Checkbox as RACCheckbox } from "react-aria-components";

import { cn } from "../lib/utils";

export interface CheckboxProps
  extends Omit<React.ComponentProps<typeof RACCheckbox>, "children" | "className"> {
  children?: React.ReactNode;
  className?: string;
}

/**
 * Accessible checkbox built on `react-aria-components` (keyboard/focus/ARIA for
 * free). The visual box is styled from the label's `data-*` state via Tailwind
 * group variants, using semantic tokens only. `isIndeterminate` shows a dash.
 */
export function Checkbox({ children, className, ...props }: CheckboxProps) {
  return (
    <RACCheckbox
      className={cn(
        "group flex items-center gap-2 text-sm text-content-primary",
        "disabled:pointer-events-none",
        className
      )}
      {...props}
    >
      <span className="relative flex h-4 w-4 shrink-0 items-center justify-center rounded border border-input bg-surface-raised transition-colors group-data-[indeterminate]:border-brand group-data-[selected]:border-brand group-data-[indeterminate]:bg-brand group-data-[selected]:bg-brand group-data-[focus-visible]:outline-none group-data-[focus-visible]:ring-2 group-data-[focus-visible]:ring-ring group-data-[disabled]:opacity-50">
        <Check
          className="absolute h-3 w-3 text-brand-foreground opacity-0 transition-opacity group-data-[selected]:opacity-100 group-data-[indeterminate]:!opacity-0"
          strokeWidth={3}
        />
        {/* Indeterminate wins over selected, so a partial "select all" reads as a dash. */}
        <Minus
          className="absolute h-3 w-3 text-brand-foreground opacity-0 transition-opacity group-data-[indeterminate]:opacity-100"
          strokeWidth={3}
        />
      </span>
      {children}
    </RACCheckbox>
  );
}
