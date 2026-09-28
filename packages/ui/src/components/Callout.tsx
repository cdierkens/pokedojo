import { AlertCircle, AlertTriangle, CheckCircle, Info } from "lucide-react";
import React from "react";

import { cn } from "../lib/utils";

interface CalloutProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Trailing control, e.g. the one action that resolves the callout. */
  actions?: React.ReactNode;
  icon?: React.ReactNode;
  title?: string;
  variant?: "caution" | "critical" | "info" | "positive";
}

const icons = {
  caution: <AlertTriangle className="h-5 w-5 text-status-caution" />,
  critical: <AlertCircle className="h-5 w-5 text-status-critical" />,
  info: <Info className="h-5 w-5 text-status-info" />,
  positive: <CheckCircle className="h-5 w-5 text-status-positive" />,
};

const variants = {
  caution: "border-status-caution/50 bg-status-caution/10 text-content-primary",
  critical: "border-status-critical/50 bg-status-critical/10 text-content-primary",
  info: "border-status-info/50 bg-status-info/10 text-content-primary",
  positive: "border-status-positive/50 bg-status-positive/10 text-content-primary",
};

export const Callout = ({
  actions,
  children,
  className,
  icon,
  title,
  variant = "info",
  ...props
}: CalloutProps) => {
  const glyph = icon ?? icons[variant];

  // With an action the body becomes a column beside it — the title stays above
  // the text, and the trailing control never squeezes the message into a
  // one-word-per-line ribbon.
  if (actions !== undefined) {
    return (
      <div
        className={cn(
          "flex w-full items-start gap-3 rounded-lg border p-4",
          variants[variant],
          className
        )}
        {...props}
      >
        <span className="mt-0.5 shrink-0">{glyph}</span>
        <div className="min-w-0 flex-1">
          {title && (
            <h5 className="mb-1 font-bold leading-none tracking-tight">
              {title}
            </h5>
          )}
          <div className="text-sm opacity-90">{children}</div>
        </div>
        <div className="shrink-0">{actions}</div>
      </div>
    );
  }

  return (
    <div
      className={cn(
        "relative w-full rounded-lg border p-4 [&>svg~*]:pl-7 [&>svg+div]:translate-y-[-3px] [&>svg]:absolute [&>svg]:left-4 [&>svg]:top-4",
        variants[variant],
        className
      )}
      {...props}
    >
      {glyph}
      {title && (
        <h5 className="mb-1 font-bold leading-none tracking-tight">
          {title}
        </h5>
      )}
      <div className="text-sm opacity-90">{children}</div>
    </div>
  );
};
