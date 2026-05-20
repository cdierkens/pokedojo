import { useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Card } from './Card.js';

interface DiscardViewerProps {
  cardIds: string[];
  onClose: () => void;
}

export function DiscardViewer({ cardIds, onClose }: DiscardViewerProps) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4"
        onClick={onClose}
      >
        <motion.div
          initial={{ scale: 0.95 }}
          animate={{ scale: 1 }}
          exit={{ scale: 0.95 }}
          className="bg-surface-raised rounded-2xl p-6 max-w-2xl w-full border border-border/50 shadow-2xl"
          onClick={e => e.stopPropagation()}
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
            <button
              onClick={onClose}
              className="text-sm text-brand hover:underline"
            >
              Close
            </button>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
