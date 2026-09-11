import React from "react";

import { cn } from "../lib/utils";

export type PanelProps = React.HTMLAttributes<HTMLDivElement>;

export function Panel({ children, className, ...props }: PanelProps) {
  return (
    <div className={cn("rounded-lg border border-border bg-surface-raised p-4 sm:p-5", className)} {...props}>
      {children}
    </div>
  );
}
