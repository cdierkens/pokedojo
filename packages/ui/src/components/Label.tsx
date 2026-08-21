import React from "react";

import { cn } from "../lib/utils";

export type LabelProps = React.LabelHTMLAttributes<HTMLLabelElement>;

/**
 * Form label. Use with `htmlFor` + the control's `id` for an accessible name.
 */
export const Label = React.forwardRef<HTMLLabelElement, LabelProps>(
  ({ className, ...props }, ref) => {
    return (
      <label
        className={cn("text-sm font-medium text-content-primary", className)}
        ref={ref}
        {...props}
      />
    );
  }
);

Label.displayName = "Label";
