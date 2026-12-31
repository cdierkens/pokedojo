import React from "react";

import { cn } from "../lib/utils";

export interface StatGridProps extends React.HTMLAttributes<HTMLDListElement> {
  readonly children: React.ReactNode;
}

export function StatGrid({ children, className, ...props }: StatGridProps) {
  return (
    <dl className={cn("not-prose grid grid-cols-2 gap-4 md:grid-cols-4", className)} {...props}>
      {children}
    </dl>
  );
}
