import { motion } from 'framer-motion';
import { Modal, ModalOverlay, Button } from 'react-aria-components';
import { Card } from './Card.js';

interface DiscardViewerProps {
  cardIds: string[];
  onClose: () => void;
}

export function DiscardViewer({ cardIds, onClose }: DiscardViewerProps) {
  return (
    <ModalOverlay
      isOpen
      onOpenChange={(open) => { if (!open) onClose(); }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 entering:animate-in entering:fade-in exiting:animate-out exiting:fade-out"
    >
      <Modal
        className="bg-surface-raised rounded-2xl p-6 max-w-2xl w-full border border-border/50 shadow-2xl entering:animate-in entering:zoom-in-95 exiting:animate-out exiting:zoom-out-95"
        style={{ outline: 'none' }}
      >
        <h3 className="text-lg font-semibold text-content-primary mb-4">Discard Pile</h3>
        <div className="flex flex-wrap gap-2 max-h-96 overflow-y-auto">
          {cardIds.map(id => (
            <Card key={id} cardId={id} size="sm" />
          ))}
          {cardIds.length === 0 && (
            <p className="text-content-muted text-sm">Empty</p>
          )}
        </div>
        <div className="mt-4 flex justify-end">
          <Button
            onPress={onClose}
            className="text-sm text-brand hover:underline focus:outline-none focus:ring-2 focus:ring-brand rounded px-2 py-1"
          >
            Close
          </Button>
        </div>
      </Modal>
    </ModalOverlay>
  );
}
