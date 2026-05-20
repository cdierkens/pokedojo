import { motion, AnimatePresence } from 'framer-motion';
import type { DecisionChoice } from '@pokedojo/types';
import { Button } from '@pokedojo/ui';

interface ConsequenceOverlayProps {
  choice: DecisionChoice;
  onContinue: () => void;
}

export function ConsequenceOverlay({ choice, onContinue }: ConsequenceOverlayProps) {
  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4"
      >
        <motion.div
          initial={{ scale: 0.95, y: 20 }}
          animate={{ scale: 1, y: 0 }}
          exit={{ scale: 0.95, y: 20 }}
          className="bg-surface-100 rounded-2xl p-8 max-w-lg w-full border border-border/50 shadow-2xl"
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
            <Button variant="brand" onClick={onContinue}>
              Continue
            </Button>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
