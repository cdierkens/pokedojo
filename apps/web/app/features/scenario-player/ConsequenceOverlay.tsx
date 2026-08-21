import type { DecisionChoice } from '@pokedojo/types';

import { Button } from '@pokedojo/ui';
import { AnimatePresence, motion } from 'framer-motion';

interface ConsequenceOverlayProps {
  choice: DecisionChoice;
  onContinue: () => void;
}

export function ConsequenceOverlay({ choice, onContinue }: ConsequenceOverlayProps) {
  return (
    <AnimatePresence>
      <motion.div
        animate={{ opacity: 1 }}
        className="fixed inset-0 bg-overlay/60 flex items-center justify-center z-50 p-4"
        exit={{ opacity: 0 }}
        initial={{ opacity: 0 }}
      >
        <motion.div
          animate={{ scale: 1, y: 0 }}
          className="bg-surface-100 rounded-2xl p-8 max-w-lg w-full border border-border/50 shadow-2xl"
          exit={{ scale: 0.95, y: 20 }}
          initial={{ scale: 0.95, y: 20 }}
        >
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
          <div className="bg-surface-200 rounded-lg p-4 border-l-4 border-brand">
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
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
