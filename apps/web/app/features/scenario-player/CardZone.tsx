import { AnimatePresence, motion } from 'framer-motion';
import { Card } from './Card.js';

interface CardZoneProps {
  label: string;
  cardIds: string[];
  maxSlots?: number;
  faceDown?: boolean;
  count?: number;
  onClick?: () => void;
  clickable?: boolean;
}

export function CardZone({ label, cardIds, maxSlots, faceDown = false, count, onClick, clickable = false }: CardZoneProps) {
  const slots = maxSlots ?? cardIds.length;

  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs text-content-muted uppercase tracking-wider">{label}</span>
      <motion.div className="flex gap-1 flex-wrap" layout>
        <AnimatePresence mode="popLayout">
          {cardIds.map(id => (
            <motion.div
              key={id}
              layout
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.8, transition: { duration: 0.15 } }}
              transition={{ type: 'spring', stiffness: 300, damping: 25 }}
            >
              <Card cardId={id} size="sm" faceDown={faceDown} />
            </motion.div>
          ))}
        </AnimatePresence>
        {Array.from({ length: Math.max(0, slots - cardIds.length) }).map((_, i) => (
          <div key={`empty-${i}`} className="w-12 h-16 rounded-lg border-2 border-dashed border-border/30" />
        ))}
        {count !== undefined && (
          <motion.span className="text-sm text-content-secondary self-center ml-2" layout>{count}</motion.span>
        )}
      </motion.div>
      {clickable && onClick && (
        <button
          onClick={onClick}
          className="text-xs text-brand hover:underline mt-1 self-start"
        >
          Inspect
        </button>
      )}
    </div>
  );
}
