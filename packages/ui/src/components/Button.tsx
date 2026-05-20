import React from "react";
import { cn } from "../lib/utils";

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "brand" | "positive" | "caution" | "critical" | "info" | "secondary" | "ghost";
  size?: "sm" | "md" | "lg";
}

/**
 * Intent-First Button Atom
 * Uses semantic variants mapped to TCG strategic roles.
 */
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = "brand", size = "md", className, ...props }, ref) => {
    const baseStyles = "inline-flex items-center justify-center rounded-md font-bold text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50";
    
    const variants = {
      brand: "bg-brand text-brand-foreground hover:bg-brand/90",
      positive: "bg-status-positive text-status-positive-foreground hover:bg-status-positive/90",
      caution: "bg-status-caution text-status-caution-foreground hover:bg-status-caution/90",
      critical: "bg-status-critical text-status-critical-foreground hover:bg-status-critical/90",
      info: "bg-status-info text-status-info-foreground hover:bg-status-info/90",
      secondary: "bg-secondary text-secondary-foreground hover:bg-secondary/80",
      ghost: "hover:bg-accent hover:text-accent-foreground",
    };

    const sizes = {
      sm: "h-8 px-3 text-xs",
      md: "h-10 px-4 py-2",
      lg: "h-12 px-8",
    };

    return (
      <button
        ref={ref}
        className={cn(baseStyles, variants[variant], sizes[size], className)}
        {...props}
      />
    );
  }
);

Button.displayName = "Button";
