import { Loader2 } from "lucide-react";
import React from "react";

import { cn } from "../lib/utils";

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  isLoading?: boolean;
  size?: "lg" | "md" | "sm";
  variant?: "brand" | "caution" | "critical" | "ghost" | "info" | "outline" | "positive" | "secondary";
}

/**
 * Intent-First Button Atom
 * Uses semantic variants mapped to TCG strategic roles.
 */
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ children, className, disabled, isLoading = false, size = "md", variant = "brand", ...props }, ref) => {
    const baseStyles = "inline-flex items-center justify-center rounded-md font-bold text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50";
    
    const variants = {
      brand: "bg-brand text-brand-foreground hover:bg-brand/90",
      caution: "bg-status-caution text-status-caution-foreground hover:bg-status-caution/90",
      critical: "bg-status-critical text-status-critical-foreground hover:bg-status-critical/90",
      ghost: "hover:bg-accent hover:text-accent-foreground",
      info: "bg-status-info text-status-info-foreground hover:bg-status-info/90",
      outline: "border border-input bg-surface-raised text-content-primary hover:bg-surface-sunken",
      positive: "bg-status-positive text-status-positive-foreground hover:bg-status-positive/90",
      secondary: "bg-secondary text-secondary-foreground hover:bg-secondary/80",
    };

    const sizes = {
      lg: "h-12 px-8",
      md: "h-10 px-4 py-2",
      sm: "h-8 px-3 text-xs",
    };

    return (
      <button
        className={cn(baseStyles, variants[variant], sizes[size], className)}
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
