import { ToggleButton, ToggleButtonGroup } from "react-aria-components";

import { cn } from "../lib/utils";

export interface ToggleChipGroupProps {
  "aria-label": string;
  className?: string;
  /** Locks every chip. Use when something else already owns this choice. */
  isDisabled?: boolean;
  onChange: (value: ReadonlySet<string>) => void;
  options: readonly ToggleChipOption[];
  value: ReadonlySet<string>;
}

export interface ToggleChipOption {
  label: string;
  value: string;
}

/**
 * Multi-select chip group (OR within the group). Built on react-aria
 * `ToggleButtonGroup` for roving focus and pressed-state ARIA. Each chip
 * carries the complete control contract via `data-selected` variants.
 */
export function ToggleChipGroup({ "aria-label": ariaLabel, className, isDisabled, onChange, options, value }: ToggleChipGroupProps) {
  return (
    <ToggleButtonGroup
      aria-label={ariaLabel}
      className={cn("flex flex-wrap gap-2", className)}
      isDisabled={isDisabled}
      onSelectionChange={(keys) => onChange(new Set([...keys].map(String)))}
      selectedKeys={value}
      selectionMode="multiple"
    >
      {options.map((option) => (
        <ToggleButton
          className={cn(
            "inline-flex h-8 items-center rounded-full border border-input bg-surface-raised px-3 text-xs font-semibold text-content-primary transition-colors",
            "hover:bg-surface-sunken",
            "data-[selected]:border-brand data-[selected]:bg-brand data-[selected]:text-brand-foreground",
            "data-[focus-visible]:outline-none data-[focus-visible]:ring-2 data-[focus-visible]:ring-ring",
            "data-[disabled]:pointer-events-none data-[disabled]:opacity-50"
          )}
          id={option.value}
          key={option.value}
        >
          {option.label}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
}
