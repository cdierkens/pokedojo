import React from "react";
import { Switch as RACSwitch } from "react-aria-components";

import { cn } from "../lib/utils";

export interface SwitchProps
  extends Omit<React.ComponentProps<typeof RACSwitch>, "children" | "className"> {
  children?: React.ReactNode;
  className?: string;
}

/**
 * Accessible switch/toggle built on `react-aria-components`. The track and
 * thumb are styled from the label's `data-*` state via Tailwind group variants,
 * using semantic tokens only.
 */
export function Switch({ children, className, ...props }: SwitchProps) {
  return (
    <RACSwitch
      className={cn(
        "group flex items-center gap-2 text-sm text-content-primary",
        "disabled:pointer-events-none",
        className
      )}
      {...props}
    >
      <span className="flex h-6 w-11 shrink-0 items-center rounded-full border border-input bg-surface-sunken p-0.5 transition-colors group-data-[selected]:border-brand group-data-[selected]:bg-brand group-data-[focus-visible]:outline-none group-data-[focus-visible]:ring-2 group-data-[focus-visible]:ring-ring group-data-[disabled]:opacity-50">
        <span className="h-4 w-4 translate-x-0 rounded-full bg-content-subtle transition-transform group-data-[selected]:translate-x-5 group-data-[selected]:bg-brand-foreground" />
      </span>
      {children}
    </RACSwitch>
  );
}
