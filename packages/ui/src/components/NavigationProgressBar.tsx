import { cn } from "../lib/utils";

export interface NavigationProgressBarProps {
  /** True while a route transition (navigation or submission) is pending. */
  active: boolean;
}

/**
 * Thin indeterminate progress bar pinned to the top of the viewport. Render
 * this once, globally, driven by `useNavigation().state !== "idle"`, so a
 * link click always gives immediate visual feedback while the next route's
 * data loads — instead of the page appearing to do nothing.
 */
export function NavigationProgressBar({ active }: NavigationProgressBarProps) {
  return (
    <div
      aria-hidden={!active}
      aria-label="Loading"
      className={cn(
        "fixed inset-x-0 top-0 z-[100] h-1 overflow-hidden transition-opacity duration-200",
        active ? "opacity-100" : "opacity-0",
      )}
      role="progressbar"
    >
      {active && (
        <div className="h-full w-1/3 animate-nav-progress bg-brand motion-reduce:w-full motion-reduce:animate-none" />
      )}
    </div>
  );
}
