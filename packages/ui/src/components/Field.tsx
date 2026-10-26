import React, { useId } from "react";

import { cn } from "../lib/utils";
import { Label } from "./Label";

export interface FieldProps {
  children: React.ReactNode;
  className?: string;
  description?: React.ReactNode;
  error?: React.ReactNode;
  htmlFor?: string;
  label?: React.ReactNode;
}

/**
 * Composes a labeled control with hint + error slots. The control receives its
 * accessible name through `label` + `htmlFor`; `description` and `error` are
 * rendered below with stable ids available to the control for aria wiring.
 */
export function Field({ children, className, description, error, htmlFor, label }: FieldProps) {
  const descriptionId = useId();
  const errorId = useId();

  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      {label ? <Label htmlFor={htmlFor}>{label}</Label> : null}
      {children}
      {description && !error ? (
        <p className="text-xs text-content-subtle" id={descriptionId}>
          {description}
        </p>
      ) : null}
      {error ? (
        <p className="text-xs text-status-critical" id={errorId} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
