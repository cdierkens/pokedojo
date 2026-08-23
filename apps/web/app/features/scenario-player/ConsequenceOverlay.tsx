import type { DecisionChoice } from '@pokedojo/types';

import { Button } from '@pokedojo/ui';
import { Dialog, Heading, Modal, ModalOverlay } from 'react-aria-components';

interface ConsequenceOverlayProps {
  choice: DecisionChoice;
  onContinue: () => void;
}

export function ConsequenceOverlay({ choice, onContinue }: ConsequenceOverlayProps) {
  return (
    <ModalOverlay
      className="fixed inset-0 z-50 flex items-center justify-center bg-overlay/60 p-4 entering:animate-in entering:fade-in exiting:animate-out exiting:fade-out"
      isDismissable
      isOpen
      onOpenChange={(open) => { if (!open) onContinue(); }}
    >
      <Modal
        className="max-w-lg w-full rounded-2xl border border-border/50 bg-surface-raised p-8 shadow-2xl entering:animate-in entering:zoom-in-95 exiting:animate-out exiting:zoom-out-95"
        style={{ outline: 'none' }}
      >
        <Dialog aria-label="Decision consequence" className="outline-none">
          <Heading className="sr-only" slot="title">Decision consequence</Heading>
          <div className="mb-4">
            <span className={`inline-block px-2 py-1 rounded text-xs font-semibold ${
              choice.isCorrect
                ? 'bg-status-positive/20 text-status-positive'
                : 'bg-status-caution/20 text-status-caution'
            }`}>
              {choice.isCorrect ? "Pro Play" : "Suboptimal"}
            </span>
          </div>
          <p className="text-content-primary text-base mb-4">{choice.consequenceNarrative}</p>
          <div className="bg-surface-sunken rounded-lg p-4 border-l-4 border-brand">
            <p className="text-content-secondary text-sm">
              <span className="font-semibold text-content-primary">Coach's Note:</span>{' '}
              {choice.explanation}
            </p>
          </div>
          <div className="mt-6 flex justify-end">
            <Button onClick={onContinue} variant="brand">
              Continue
            </Button>
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
}
