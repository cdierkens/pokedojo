import { Inbox } from "lucide-react";
import React from "react";

import { cn } from "../lib/utils";

export interface EmptyStateProps extends React.HTMLAttributes<HTMLDivElement> {
  action?: React.ReactNode;
  description?: React.ReactNode;
  icon?: React.ReactNode;
  title: string;
}

/**
 * Placeholder for zero-result and empty screens. Always render a real empty
 * state — never leave a blank page when there is no data.
 */
export function EmptyState({
  action,
  className,
  description,
  icon,
  title,
  ...props
}: EmptyStateProps) {
  return (
    <div
      className={cn("flex flex-col items-center justify-center gap-3 py-16 text-center", className)}
      {...props}
    >
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-surface-subdued text-content-subtle">
        {icon ?? <Inbox className="h-6 w-6" />}
      </div>
      <div className="flex flex-col gap-1">
        <h3 className="text-base font-semibold text-content-primary">{title}</h3>
        {description ? (
          <p className="text-sm text-content-subtle">{description}</p>
        ) : null}
      </div>
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}
