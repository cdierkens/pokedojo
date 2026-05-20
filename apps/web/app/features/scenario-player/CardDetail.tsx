import { motion, AnimatePresence } from 'framer-motion';
import { Card } from './Card.js';

interface CardDetailProps {
  cardId: string;
  onClose: () => void;
}

export function CardDetail({ cardId, onClose }: CardDetailProps) {
  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 bg-black/70 flex items-center justify-center z-50 p-4"
        onClick={onClose}
      >
        <motion.div
          initial={{ scale: 0.9, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          exit={{ scale: 0.9, opacity: 0 }}
          transition={{ type: 'spring', damping: 25, stiffness: 300 }}
          className="bg-surface-raised rounded-2xl p-6 max-w-md w-full border border-border/50 shadow-2xl"
          onClick={e => e.stopPropagation()}
        >
          <div className="flex justify-between items-center mb-4">
            <h3 className="text-lg font-semibold text-content-primary">{cardId}</h3>
            <button
              onClick={onClose}
              className="text-content-muted hover:text-content-primary transition-colors"
            >
              <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
          <div className="flex justify-center">
            <Card cardId={cardId} size="lg" />
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
