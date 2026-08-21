import React from "react";

import { cn } from "../lib/utils";

export type InputProps = React.InputHTMLAttributes<HTMLInputElement>;

/**
 * Single-line text input.
 *
 * Completes the full control contract in one place: surface + content +
 * placeholder tokens, border, radius, visible keyboard focus ring, and
 * disabled state. Never hand-roll a raw `<input>`.
 */
export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type = "text", ...props }, ref) => {
    return (
      <input
        className={cn(
          "h-10 w-full rounded-md border border-input bg-surface-raised px-3 py-2 text-sm text-content-primary placeholder:text-content-subtle",
          "focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          "disabled:pointer-events-none disabled:opacity-50",
          className
        )}
        ref={ref}
        type={type}
        {...props}
      />
    );
  }
);

Input.displayName = "Input";
