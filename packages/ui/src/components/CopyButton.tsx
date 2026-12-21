import { AlertTriangle, Check, Copy } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";

import { cn } from "../lib/utils";
import { Button } from "./Button";

const STATUS_ICONS = { copied: Check, failed: AlertTriangle, idle: Copy } as const;

interface CopyButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "children" | "onClick"> {
  /** Feedback label shown after a successful copy. Defaults to "Copied". */
  readonly copiedLabel?: string;
  /** Feedback label shown when the copy fails. Unset keeps the idle label (silent failure). */
  readonly failedLabel?: string;
  /** Idle label. Defaults to "Copy". */
  readonly label?: string;
  readonly size?: "md" | "sm";
  /** Text written to the clipboard on click. */
  readonly value: string;
  readonly variant?: React.ComponentProps<typeof Button>["variant"];
}

type CopyStatus = keyof typeof STATUS_ICONS;

/**
 * CopyButton — copies `value` to the clipboard and surfaces a transient
 * "Copied" confirmation. Composes the Button primitive (pending/disabled and
 * semantic variants come from it). Without `failedLabel` it silently no-ops
 * when the Clipboard API is unavailable or the write is rejected; with it, the
 * failure label flashes instead.
 */
export const CopyButton = React.forwardRef<HTMLButtonElement, CopyButtonProps>(
  (
    {
      className,
      copiedLabel = "Copied",
      failedLabel,
      label = "Copy",
      size = "sm",
      value,
      variant = "outline",
      ...props
    },
    ref,
  ) => {
    const [status, setStatus] = useState<CopyStatus>("idle");
    const [copying, setCopying] = useState(false);
    const timer = useRef<null | ReturnType<typeof setTimeout>>(null);

    useEffect(
      () => () => {
        if (timer.current !== null) clearTimeout(timer.current);
      },
      [],
    );

    const flash = (next: Exclude<CopyStatus, "idle">) => {
      setStatus(next);
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = setTimeout(() => setStatus("idle"), 2000);
    };

    const fail = () => {
      if (failedLabel !== undefined) flash("failed");
    };

    const handleCopy = () => {
      const write = navigator.clipboard?.writeText(value);
      if (write === undefined) {
        fail();
        return;
      }
      setCopying(true);
      void write.then(
        () => {
          setCopying(false);
          flash("copied");
        },
        () => {
          setCopying(false);
          fail();
        },
      );
    };

    const labels: Record<CopyStatus, string> = { copied: copiedLabel, failed: failedLabel ?? label, idle: label };
    const Icon = STATUS_ICONS[status];

    return (
      <Button
        aria-label={labels[status]}
        className={cn("gap-1.5", className)}
        isLoading={copying}
        onClick={handleCopy}
        ref={ref}
        size={size}
        type="button"
        variant={variant}
        {...props}
      >
        <Icon aria-hidden="true" className="h-4 w-4" />
        <span aria-live="polite">{labels[status]}</span>
      </Button>
    );
  },
);

CopyButton.displayName = "CopyButton";