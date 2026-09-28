import { useId } from "react";

import { cn } from "../lib/utils";
import { Input } from "./Input";
import { Label } from "./Label";

export interface RangeInputProps {
  className?: string;
  /** Locks both bounds. Use when something else already owns this range. */
  isDisabled?: boolean;
  label: string;
  onChange: (value: RangeValue) => void;
  value: RangeValue;
}

export interface RangeValue {
  max?: number;
  min?: number;
}

/**
 * Inclusive numeric range as a labelled min/max pair. Empty bounds are
 * omitted from the emitted value so `{}` means "no constraint".
 */
export function RangeInput({ className, isDisabled, label, onChange, value }: RangeInputProps) {
  const id = useId();
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <Label id={`${id}-label`}>{label}</Label>
      <div aria-labelledby={`${id}-label`} className="flex items-center gap-2" role="group">
        <Input
          aria-label={`${label} minimum`}
          disabled={isDisabled}
          inputMode="numeric"
          min={0}
          onChange={(event) => onChange(withBound(value, "min", parseBound(event.target.value)))}
          placeholder="Min"
          type="number"
          value={value.min ?? ""}
        />
        <span className="text-sm text-content-subtle">–</span>
        <Input
          aria-label={`${label} maximum`}
          disabled={isDisabled}
          inputMode="numeric"
          min={0}
          onChange={(event) => onChange(withBound(value, "max", parseBound(event.target.value)))}
          placeholder="Max"
          type="number"
          value={value.max ?? ""}
        />
      </div>
    </div>
  );
}

function parseBound(raw: string): number | undefined {
  if (raw.trim() === "") return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

function withBound(value: RangeValue, key: "max" | "min", bound: number | undefined): RangeValue {
  const next: RangeValue = {
    ...(key === "min" ? {} : value.min === undefined ? {} : { min: value.min }),
    ...(key === "max" ? {} : value.max === undefined ? {} : { max: value.max }),
  };
  if (bound === undefined) return next;
  return key === "min" ? { ...next, min: bound } : { ...next, max: bound };
}
