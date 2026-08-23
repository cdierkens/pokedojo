import React from "react";

import { cn } from "../lib/utils";

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: "brand" | "caution" | "critical" | "info" | "outline" | "positive" | "secondary";
}

const variants = {
  brand: "bg-brand text-brand-foreground",
  caution: "bg-status-caution text-status-caution-foreground",
  critical: "bg-status-critical text-status-critical-foreground",
  info: "bg-status-info text-status-info-foreground",
  outline: "border border-border bg-transparent text-content-secondary",
  positive: "bg-status-positive text-status-positive-foreground",
  secondary: "bg-secondary text-secondary-foreground",
};

/**
 * Inline tag/label. Semantic variants mirror `Button`. Use for tags, roles, and
 * status labels — never hand-roll a styled span.
 */
export function Badge({ className, variant = "secondary", ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold",
        variants[variant],
        className
      )}
      {...props}
    />
  );
}
