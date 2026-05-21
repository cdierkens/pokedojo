import { useState, useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Card } from './Card.js';

interface HandViewerProps {
  cardIds: readonly string[];
  onCardClick: (cardId: string) => void;
}

export function HandViewer({ cardIds, onCardClick }: HandViewerProps) {
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (!expanded) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setExpanded(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [expanded]);

  if (cardIds.length === 0) {
    return (
      <div className="text-xs text-content-muted uppercase tracking-wider">
        No cards
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <button
        onClick={() => setExpanded(!expanded)}
        className="text-xs text-content-muted uppercase tracking-wider hover:text-brand transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand rounded px-1"
        aria-expanded={expanded}
        aria-label={`${cardIds.length} cards in hand`}
      >
        {cardIds.length} card{cardIds.length !== 1 ? 's' : ''}
      </button>

      <AnimatePresence>
        {expanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden"
          >
            <motion.div
              className="flex gap-1.5 flex-nowrap overflow-x-auto pb-1 pt-1"
              layout
            >
              <AnimatePresence mode="popLayout">
                {cardIds.map(id => (
                  <motion.div
                    key={id}
                    layout
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ type: 'spring', stiffness: 300, damping: 25 }}
                  >
                    <Card
                      cardId={id}
                      size="sm"
                      onClick={() => onCardClick(id)}
                    />
                  </motion.div>
                ))}
              </AnimatePresence>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
