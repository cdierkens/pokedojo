import { MoreHorizontal } from "lucide-react";
import React from "react";
import {
  MenuTrigger,
  Popover,
  Button as RACButton,
  Menu as RACMenu,
  MenuItem as RACMenuItem,
  type MenuItemProps as RACMenuItemProps,
} from "react-aria-components";

import { cn } from "../lib/utils";

export interface MenuItemProps extends Omit<RACMenuItemProps, "className"> {
  className?: string;
  tone?: "critical" | "default";
}

export interface MenuProps {
  children: React.ReactNode;
  className?: string;
  /** Accessible name for the icon-only trigger, e.g. "Match actions". */
  label: string;
  placement?: "bottom end" | "bottom start" | "top end" | "top start";
}

/** Overflow (⋯) menu: keyboard navigable, closes on select, Esc, or outside click. */
export function Menu({ children, className, label, placement = "bottom end" }: MenuProps) {
  return (
    <MenuTrigger>
      <RACButton
        aria-label={label}
        className={cn(
          "inline-flex h-8 w-8 items-center justify-center rounded-md text-content-secondary transition-colors outline-none",
          "hover:bg-accent hover:text-accent-foreground data-[focus-visible]:ring-2 data-[focus-visible]:ring-ring data-[disabled]:opacity-50",
          className
        )}
      >
        <MoreHorizontal aria-hidden className="h-4 w-4" />
      </RACButton>
      <Popover
        className="min-w-44 rounded-lg border border-border bg-surface-raised p-1 shadow-lg outline-none"
        placement={placement}
      >
        <RACMenu className="outline-none">{children}</RACMenu>
      </Popover>
    </MenuTrigger>
  );
}

export function MenuItem({ className, tone = "default", ...props }: MenuItemProps) {
  return (
    <RACMenuItem
      className={cn(
        "flex cursor-default items-center gap-2 rounded-md px-3 py-1.5 text-sm outline-none",
        tone === "critical" ? "text-status-critical" : "text-content-primary",
        "data-[focused]:bg-surface-sunken data-[disabled]:opacity-50",
        className
      )}
      {...props}
    />
  );
}
