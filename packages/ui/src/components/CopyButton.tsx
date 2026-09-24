import { Check, Copy } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";

import { cn } from "../lib/utils";
import { Button } from "./Button";

interface CopyButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "children" | "onClick"> {
  /** Feedback label shown after a successful copy. Defaults to "Copied". */
  readonly copiedLabel?: string;
  /** Idle label. Defaults to "Copy". */
  readonly label?: string;
  readonly size?: "md" | "sm";
  /** Text written to the clipboard on click. */
  readonly value: string;
  readonly variant?: React.ComponentProps<typeof Button>["variant"];
}

/**
 * CopyButton — copies `value` to the clipboard and surfaces a transient
 * "Copied" confirmation. Composes the Button primitive (pending/disabled and
 * semantic variants come from it). Silently no-ops when the Clipboard API is
 * unavailable so a dead button never blocks the page.
 */
export const CopyButton = React.forwardRef<HTMLButtonElement, CopyButtonProps>(
  (
    { className, copiedLabel = "Copied", label = "Copy", size = "sm", value, variant = "outline", ...props },
    ref,
  ) => {
    const [copied, setCopied] = useState(false);
    const [copying, setCopying] = useState(false);
    const timer = useRef<null | ReturnType<typeof setTimeout>>(null);

    useEffect(
      () => () => {
        if (timer.current !== null) clearTimeout(timer.current);
      },
      [],
    );

    const handleCopy = () => {
      const write = navigator.clipboard?.writeText(value);
      if (write === undefined) return;
      setCopying(true);
      void write.then(
        () => {
          setCopying(false);
          setCopied(true);
          if (timer.current !== null) clearTimeout(timer.current);
          timer.current = setTimeout(() => setCopied(false), 2000);
        },
        () => {
          setCopying(false);
        },
      );
    };

    return (
      <Button
        aria-label={copied ? copiedLabel : label}
        className={cn("gap-1.5", className)}
        isLoading={copying}
        onClick={handleCopy}
        ref={ref}
        size={size}
        type="button"
        variant={variant}
        {...props}
      >
        {copied ? <Check aria-hidden="true" className="h-4 w-4" /> : <Copy aria-hidden="true" className="h-4 w-4" />}
        {copied ? copiedLabel : label}
      </Button>
    );
  },
);

CopyButton.displayName = "CopyButton";