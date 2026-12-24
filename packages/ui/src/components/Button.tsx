import { Loader2 } from "lucide-react";
import React from "react";

import { cn } from "../lib/utils";

export type ButtonSize = "lg" | "md" | "sm";
export type ButtonVariant =
  | "brand"
  | "caution"
  | "critical"
  | "ghost"
  | "info"
  | "outline"
  | "positive"
  | "secondary";

interface ButtonStyleOptions {
  className?: string;
  size?: ButtonSize;
  variant?: ButtonVariant;
}

const BASE_STYLES =
  "inline-flex items-center justify-center whitespace-nowrap rounded-md font-bold text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50";

const VARIANTS: Record<ButtonVariant, string> = {
  brand: "bg-brand text-brand-foreground hover:bg-brand/90",
  caution: "bg-status-caution text-status-caution-foreground hover:bg-status-caution/90",
  critical: "bg-status-critical text-status-critical-foreground hover:bg-status-critical/90",
  ghost: "hover:bg-accent hover:text-accent-foreground",
  info: "bg-status-info text-status-info-foreground hover:bg-status-info/90",
  outline: "border border-input bg-surface-raised text-content-primary hover:bg-surface-sunken",
  positive: "bg-status-positive text-status-positive-foreground hover:bg-status-positive/90",
  secondary: "bg-secondary text-secondary-foreground hover:bg-secondary/80",
};

const SIZES: Record<ButtonSize, string> = {
  lg: "h-12 px-8",
  md: "h-10 px-4 py-2",
  sm: "h-8 px-3 text-xs",
};

export interface ButtonLinkProps extends React.AnchorHTMLAttributes<HTMLAnchorElement> {
  size?: ButtonSize;
  variant?: ButtonVariant;
}

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  isLoading?: boolean;
  size?: ButtonSize;
  variant?: ButtonVariant;
}

function buttonClassName({ className, size = "md", variant = "brand" }: ButtonStyleOptions) {
  return cn(BASE_STYLES, VARIANTS[variant], SIZES[size], className);
}

/**
 * Intent-First Button Atom
 * Uses semantic variants mapped to TCG strategic roles.
 */
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ children, className, disabled, isLoading = false, size = "md", variant = "brand", ...props }, ref) => {
    return (
      <button
        className={buttonClassName({ className, size, variant })}
        disabled={disabled || isLoading}
        ref={ref}
        {...props}
      >
        {isLoading && <Loader2 className={cn("h-4 w-4 animate-spin", children ? "mr-2" : undefined)} />}
        {children}
      </button>
    );
  }
);

Button.displayName = "Button";

/**
 * Link styled as a Button. Use this for navigation calls to action instead of
 * styling an anchor or Router Link with button classes inline.
 */
export const ButtonLink = React.forwardRef<HTMLAnchorElement, ButtonLinkProps>(
  ({ children, className, size = "md", variant = "brand", ...props }, ref) => (
    <a className={buttonClassName({ className, size, variant })} ref={ref} {...props}>
      {children}
    </a>
  )
);

ButtonLink.displayName = "ButtonLink";
