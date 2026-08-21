import { AnimatePresence } from 'framer-motion';
import { useEffect } from 'react';
import { Button, Dialog, Heading, Modal, ModalOverlay } from 'react-aria-components';

import { Card } from './Card.js';

interface CardDetailProps {
  cardId: string;
  onClose: () => void;
}

export function CardDetail({ cardId, onClose }: CardDetailProps) {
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
    <AnimatePresence>
      <ModalOverlay
        className="fixed inset-0 z-50 flex items-center justify-center bg-overlay/80 backdrop-blur-sm entering:animate-in entering:fade-in exiting:animate-out exiting:fade-out"
        isDismissable
        isOpen
        onOpenChange={(open) => { if (!open) onClose(); }}
      >
        <Modal
          className="relative flex flex-col items-center justify-center p-2 entering:animate-in entering:zoom-in-95 exiting:animate-out exiting:zoom-out-95"
          style={{ outline: 'none' }}
        >
          <Dialog aria-label={`Card details for ${cardId}`} className="outline-none">
            {({ close }) => (
              <>
                <Heading className="sr-only" slot="title">Card: {cardId}</Heading>
                <Button
                  autoFocus
                  className="absolute -top-10 right-0 text-white/70 hover:text-white transition-colors focus:outline-none focus:ring-2 focus:ring-brand rounded"
                  onPress={close}
                >
                  <svg className="h-8 w-8" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
                    <path d="M6 18L18 6M6 6l12 12" strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} />
                  </svg>
                </Button>

                <div className="max-h-[90vh] w-auto">
                  <Card cardId={cardId} size="xl" />
                </div>

                <p className="text-white/50 text-sm mt-3 font-mono">{cardId}</p>
              </>
            )}
          </Dialog>
        </Modal>
      </ModalOverlay>
    </AnimatePresence>
  );
}
