import { useEffect } from 'react';
import { Button, Dialog, Heading, Modal, ModalOverlay } from 'react-aria-components';

import { Card } from './Card.js';

interface DiscardViewerProps {
  cardIds: string[];
  onClose: () => void;
}

export function DiscardViewer({ cardIds, onClose }: DiscardViewerProps) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [onClose]);

  return (
    <ModalOverlay
      className="fixed inset-0 z-50 flex items-center justify-center bg-overlay/60 entering:animate-in entering:fade-in exiting:animate-out exiting:fade-out"
      isDismissable
      isOpen
      onOpenChange={(open) => { if (!open) onClose(); }}
    >
      <Modal
        className="bg-surface-raised rounded-2xl p-6 max-w-2xl w-full border border-border/50 shadow-2xl entering:animate-in entering:zoom-in-95 exiting:animate-out exiting:zoom-out-95"
        style={{ outline: 'none' }}
      >
        <Dialog aria-label="Discard pile" className="outline-none">
          <Heading className="text-lg font-semibold text-content-primary mb-4" slot="title">Discard Pile</Heading>
          <div className="flex flex-wrap gap-2 max-h-96 overflow-y-auto">
            {cardIds.map(id => (
              <Card cardId={id} key={id} size="sm" />
            ))}
            {cardIds.length === 0 && (
              <p className="text-content-subtle text-sm">Empty</p>
            )}
          </div>
          <div className="mt-4 flex justify-end">
            <Button
              className="text-sm text-brand hover:underline focus:outline-none focus:ring-2 focus:ring-brand rounded px-2 py-1"
              onPress={onClose}
            >
              Close
            </Button>
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
