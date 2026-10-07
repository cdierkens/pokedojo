import {
  Tab as RACTab,
  TabList as RACTabList,
  type TabListProps as RACTabListProps,
  TabPanel as RACTabPanel,
  type TabPanelProps as RACTabPanelProps,
  type TabProps as RACTabProps,
  Tabs as RACTabs,
  type TabsProps as RACTabsProps,
} from "react-aria-components";

import { cn } from "../lib/utils";

export type TabListProps<T extends object> = WithClassName<RACTabListProps<T>>;

export type TabPanelProps = WithClassName<RACTabPanelProps>;
export type TabProps = WithClassName<RACTabProps>;
export type TabsProps = WithClassName<RACTabsProps>;
type WithClassName<P> = Omit<P, "className"> & { className?: string };

export function Tab({ className, ...props }: TabProps) {
  return (
    <RACTab
      className={cn(
        "relative -mb-px flex cursor-default items-center gap-1.5 border-b-2 border-transparent px-3 py-2 text-sm font-medium text-content-secondary outline-none transition-colors",
        "hover:text-content-primary data-[selected]:border-brand data-[selected]:text-content-primary",
        "data-[focus-visible]:rounded-sm data-[focus-visible]:ring-2 data-[focus-visible]:ring-ring data-[disabled]:opacity-50",
        className
      )}
      {...props}
    />
  );
}

export function TabList<T extends object>({ className, ...props }: TabListProps<T>) {
  return <RACTabList className={cn("flex gap-1 border-b border-border px-2", className)} {...props} />;
}

export function TabPanel({ className, ...props }: TabPanelProps) {
  return (
    <RACTabPanel
      className={cn("min-h-0 flex-1 overflow-y-auto outline-none data-[focus-visible]:ring-2 data-[focus-visible]:ring-ring", className)}
      {...props}
    />
  );
}

/** Accessible tabs built on react-aria-components. Compose `TabList` › `Tab`, then `TabPanel`s. */
export function Tabs({ className, ...props }: TabsProps) {
  return <RACTabs className={cn("flex min-h-0 flex-col", className)} {...props} />;
}
