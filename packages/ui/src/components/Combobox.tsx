import { Loader2 } from "lucide-react";
import {
  ComboBox,
  Group,
  ListBox,
  ListBoxItem,
  Popover,
  Input as RACInput,
} from "react-aria-components";

import { cn } from "../lib/utils";

export interface ComboboxOption {
  readonly id: string;
  readonly label: string;
}

export interface ComboboxProps {
  readonly "aria-label": string;
  readonly className?: string;
  readonly emptyMessage?: string;
  readonly id?: string;
  readonly isDisabled?: boolean;
  readonly isLoading?: boolean;
  readonly name?: string;
  readonly onInputChange: (value: string) => void;
  readonly onSelect: (option: ComboboxOption) => void;
  readonly options: readonly ComboboxOption[];
  readonly placeholder?: string;
  readonly value: string;
}

/**
 * Accessible combobox with controlled input text and caller-filtered options.
 * Built on react-aria-components for keyboard navigation and ARIA wiring.
 */
export function Combobox({
  "aria-label": ariaLabel,
  className,
  emptyMessage,
  id,
  isDisabled = false,
  isLoading = false,
  name,
  onInputChange,
  onSelect,
  options,
  placeholder,
  value,
}: ComboboxProps) {
  const showEmptyState = isLoading || emptyMessage !== undefined;
  return (
    <ComboBox
      allowsCustomValue
      allowsEmptyCollection={showEmptyState}
      aria-label={ariaLabel}
      className={cn("w-full", className)}
      defaultFilter={() => true}
      id={id}
      inputValue={value}
      isDisabled={isDisabled}
      onInputChange={onInputChange}
      onSelectionChange={(key) => {
        const selected = options.find((option) => option.id === key);
        if (selected !== undefined) onSelect(selected);
      }}
      selectedKey={null}
    >
      <Group className="relative flex w-full items-center">
        <RACInput
          className={cn(
            "h-10 w-full rounded-md border border-input bg-surface-raised px-3 py-2 text-sm text-content-primary placeholder:text-content-subtle",
            "focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            "disabled:pointer-events-none disabled:opacity-50",
            isLoading ? "pr-9" : undefined,
          )}
          name={name}
          placeholder={placeholder}
        />
        {isLoading ? (
          <Loader2
            aria-hidden="true"
            className="pointer-events-none absolute right-3 h-4 w-4 animate-spin text-content-subtle"
          />
        ) : null}
      </Group>
      <Popover
        className="max-h-72 overflow-auto rounded-md border border-border bg-surface-raised p-1 shadow-lg outline-none"
        isNonModal
        placement="bottom start"
        style={{ width: "var(--trigger-width)" }}
      >
        <ListBox
          className="max-h-64 overflow-y-auto outline-none"
          renderEmptyState={() => (
            <div className="px-3 py-2 text-sm text-content-subtle">
              {isLoading ? "Loading suggestions…" : emptyMessage ?? ""}
            </div>
          )}
        >
          {options.map((option) => (
            <ListBoxItem
              className={cn(
                "flex cursor-default select-none items-center rounded-md px-3 py-2 text-sm text-content-primary outline-none",
                "data-[focused]:bg-surface-sunken data-[disabled]:opacity-50",
              )}
              id={option.id}
              key={option.id}
              textValue={option.label}
            >
              {option.label}
            </ListBoxItem>
          ))}
        </ListBox>
      </Popover>
    </ComboBox>
  );
}
