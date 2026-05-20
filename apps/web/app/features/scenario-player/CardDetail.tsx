import { useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Modal, ModalOverlay, Button, Dialog, Heading } from 'react-aria-components';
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
        isOpen
        isDismissable
        onOpenChange={(open) => { if (!open) onClose(); }}
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm entering:animate-in entering:fade-in exiting:animate-out exiting:fade-out"
      >
        <Modal
          className="relative flex flex-col items-center justify-center p-2 entering:animate-in entering:zoom-in-95 exiting:animate-out exiting:zoom-out-95"
          style={{ outline: 'none' }}
        >
          <Dialog className="outline-none" aria-label={`Card details for ${cardId}`}>
            {({ close }) => (
              <>
                <Heading slot="title" className="sr-only">Card: {cardId}</Heading>
                <Button
                  onPress={close}
                  autoFocus
                  className="absolute -top-10 right-0 text-white/70 hover:text-white transition-colors focus:outline-none focus:ring-2 focus:ring-brand rounded"
                >
                  <svg xmlns="http://www.w3.org/2000/svg" className="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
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
