import React from "react";

import { cn } from "../lib/utils";

export interface StatProps extends Omit<React.HTMLAttributes<HTMLDivElement>, "children"> {
  readonly detail?: string;
  readonly label: string;
  readonly value: string;
}

export function Stat({ className, detail, label, value, ...props }: StatProps) {
  if (label.trim() === "" || value.trim() === "") return null;

  return (
    <div className={cn("rounded-xl border border-border/50 bg-surface-raised p-4", className)} {...props}>
      <dt className="text-xs text-content-subtle uppercase tracking-wide">{label}</dt>
      <dd className="text-xl font-bold mt-1">{value}</dd>
      {detail !== undefined && detail.trim() !== "" ? (
        <dd className="mt-1 text-sm text-content-secondary">{detail}</dd>
      ) : null}
    </div>
  );
}
