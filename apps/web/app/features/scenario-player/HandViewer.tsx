import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useState } from 'react';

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
        aria-expanded={expanded}
        aria-label={`${cardIds.length} cards in hand`}
        className="text-xs text-content-muted uppercase tracking-wider hover:text-brand transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand rounded px-1"
        onClick={() => setExpanded(!expanded)}
      >
        {cardIds.length} card{cardIds.length !== 1 ? 's' : ''}
      </button>

      <AnimatePresence>
        {expanded && (
          <motion.div
            animate={{ height: 'auto', opacity: 1 }}
            className="overflow-hidden"
            exit={{ height: 0, opacity: 0 }}
            initial={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
          >
            <motion.div
              className="flex gap-1.5 flex-nowrap overflow-x-auto pb-1 pt-1"
              layout
            >
              <AnimatePresence mode="popLayout">
                {cardIds.map(id => (
                  <motion.div
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    initial={{ opacity: 0, y: 10 }}
                    key={id}
                    layout
                    transition={{ damping: 25, stiffness: 300, type: 'spring' }}
                  >
                    <Card
                      cardId={id}
                      onClick={() => onCardClick(id)}
                      size="sm"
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
