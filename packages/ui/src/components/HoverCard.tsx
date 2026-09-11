import React from "react";
import { Focusable, Tooltip, TooltipTrigger } from "react-aria-components";

import { cn } from "../lib/utils";

/** Declaration merge so `<HoverCard.Trigger>` / `<HoverCard.Content>` typecheck. */
export interface HoverCard {
  Content: typeof HoverCardContent;
  Trigger: typeof HoverCardTrigger;
}

export interface HoverCardContentProps {
  children: React.ReactNode;
  className?: string;
  containerPadding?: number;
  maxHeightClassName?: string;
  maxWidthClassName?: string;
  offset?: number;
  placement?: "bottom" | "left" | "right" | "top";
}

export interface HoverCardProps {
  children: React.ReactNode;
  closeDelay?: number;
  delay?: number;
}

export interface HoverCardTriggerProps {
  /** A single focusable element that forwards its ref to a DOM node. */
  children: React.ReactElement<React.DOMAttributes<HTMLElement>, string>;
}

/**
 * Accessible hover/focus popover built on react-aria-components Tooltip.
 * Opens on mouse hover AND keyboard focus; dismisses on Esc / mouse leave.
 * Compound usage:
 *   <HoverCard>
 *     <HoverCard.Trigger><a href="...">…</a></HoverCard.Trigger>
 *     <HoverCard.Content>…</HoverCard.Content>
 *   </HoverCard>
 * The trigger child must be a single focusable element that forwards its ref.
 */
export function HoverCard({ children, closeDelay = 150, delay = 200 }: HoverCardProps) {
  return (
    <TooltipTrigger closeDelay={closeDelay} delay={delay}>
      {children}
    </TooltipTrigger>
  );
}

export function HoverCardContent({
  children,
  className,
  containerPadding = 16,
  maxHeightClassName = "max-h-[80vh]",
  maxWidthClassName = "max-w-xs",
  offset = 8,
  placement = "bottom",
}: HoverCardContentProps) {
  return (
    <Tooltip
      className={cn(
        "overflow-y-auto rounded-xl border border-border bg-surface-raised p-3 shadow-lg outline-none",
        maxHeightClassName,
        maxWidthClassName,
        className,
      )}
      containerPadding={containerPadding}
      offset={offset}
      placement={placement}
    >
      {children}
    </Tooltip>
  );
}

export function HoverCardTrigger({ children }: HoverCardTriggerProps) {
  return <Focusable>{children}</Focusable>;
}

HoverCard.Trigger = HoverCardTrigger;
HoverCard.Content = HoverCardContent;
