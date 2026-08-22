import React from "react";
import { Dialog, Heading, Modal, ModalOverlay } from "react-aria-components";

import { Button } from "./Button";

export interface ConfirmDialogProps {
  cancelLabel?: string;
  confirmLabel?: string;
  description?: React.ReactNode;
  destructive?: boolean;
  onConfirm: () => void;
  onOpenChange: (open: boolean) => void;
  open: boolean;
  title: string;
}

/**
 * Accessible confirmation dialog (focus trap, Escape-to-close, aria-modal)
 * built on react-aria-components. Use for destructive or irreversible actions
 * instead of the native `confirm()`.
 */
export function ConfirmDialog({
  cancelLabel = "Cancel",
  confirmLabel = "Confirm",
  description,
  destructive = false,
  onConfirm,
  onOpenChange,
  open,
  title,
}: ConfirmDialogProps) {
  return (
    <ModalOverlay
      className="fixed inset-0 z-50 flex items-center justify-center bg-overlay/60 p-4"
      isDismissable
      isOpen={open}
      onOpenChange={onOpenChange}
    >
      <Modal className="w-full max-w-md rounded-xl border border-border bg-surface-raised p-6 shadow-lg outline-none">
        <Dialog aria-label={title} className="outline-none" role="alertdialog">
          {({ close }) => (
            <>
              <Heading className="text-lg font-semibold text-content-primary" slot="title">
                {title}
              </Heading>
              {description ? (
                <p className="mt-2 text-sm text-content-secondary">{description}</p>
              ) : null}
              <div className="mt-6 flex justify-end gap-3">
                <Button onClick={close} type="button" variant="outline">
                  {cancelLabel}
                </Button>
                <Button
                  onClick={() => {
                    onConfirm();
                    close();
                  }}
                  type="button"
                  variant={destructive ? "critical" : "brand"}
                >
                  {confirmLabel}
                </Button>
              </div>
            </>
          )}
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
