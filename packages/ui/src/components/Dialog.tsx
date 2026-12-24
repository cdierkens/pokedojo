import { X } from "lucide-react";
import React from "react";
import { Heading, Modal, ModalOverlay, Dialog as RACDialog } from "react-aria-components";

import { cn } from "../lib/utils";
import { Button } from "./Button";

export interface DialogProps {
  children: React.ReactNode;
  description?: React.ReactNode;
  /** Rendered in a sticky footer row, right-aligned. */
  footer?: React.ReactNode;
  onOpenChange: (open: boolean) => void;
  open: boolean;
  size?: "lg" | "md";
  title: string;
}

const sizes = {
  lg: "max-w-2xl",
  md: "max-w-md",
};

/**
 * General-purpose modal dialog (focus trap, Escape-to-close, aria-modal) built
 * on react-aria-components. Body scrolls; header and footer stay put. Use
 * `ConfirmDialog` for the confirm/cancel special case.
 */
export function Dialog({ children, description, footer, onOpenChange, open, size = "md", title }: DialogProps) {
  return (
    <ModalOverlay
      className="fixed inset-0 z-50 flex items-center justify-center bg-overlay/60 p-4"
      isDismissable
      isOpen={open}
      onOpenChange={onOpenChange}
    >
      <Modal
        className={cn(
          "flex max-h-[90vh] w-full flex-col rounded-xl border border-border bg-surface-raised shadow-lg outline-none",
          sizes[size]
        )}
      >
        <RACDialog aria-label={title} className="flex min-h-0 flex-1 flex-col outline-none">
          {({ close }) => (
            <>
              <div className="flex items-start justify-between gap-4 border-b border-border px-6 py-4">
                <div>
                  <Heading className="text-lg font-semibold text-content-primary" slot="title">
                    {title}
                  </Heading>
                  {description ? <p className="mt-1 text-sm text-content-secondary">{description}</p> : null}
                </div>
                <Button aria-label="Close" onClick={close} size="sm" type="button" variant="ghost">
                  <X className="h-4 w-4" />
                </Button>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">{children}</div>
              {footer ? (
                <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border px-6 py-4">{footer}</div>
              ) : null}
            </>
          )}
        </RACDialog>
      </Modal>
    </ModalOverlay>
  );
}
