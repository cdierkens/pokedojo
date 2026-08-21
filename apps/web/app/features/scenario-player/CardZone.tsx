import { Button } from '@pokedojo/ui';
import { AnimatePresence, motion } from 'framer-motion';

import { Card } from './Card.js';

interface CardZoneProps {
  cardIds: string[];
  clickable?: boolean;
  count?: number;
  faceDown?: boolean;
  label: string;
  maxSlots?: number;
  onClick?: () => void;
}

export function CardZone({ cardIds, clickable = false, count, faceDown = false, label, maxSlots, onClick }: CardZoneProps) {
  const slots = maxSlots ?? cardIds.length;

  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs text-content-subtle uppercase tracking-wider">{label}</span>
      <motion.div className="flex gap-1 flex-wrap" layout>
        <AnimatePresence mode="popLayout">
          {cardIds.map(id => (
            <motion.div
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.8, transition: { duration: 0.15 } }}
              initial={{ opacity: 0, scale: 0.8 }}
              key={id}
              layout
              transition={{ damping: 25, stiffness: 300, type: 'spring' }}
            >
              <Card cardId={id} faceDown={faceDown} size="sm" />
            </motion.div>
          ))}
        </AnimatePresence>
        {Array.from({ length: Math.max(0, slots - cardIds.length) }).map((_, i) => (
          <div className="w-12 h-16 rounded-lg border-2 border-dashed border-border/30" key={`empty-${i}`} />
        ))}
        {count !== undefined && (
          <motion.span className="text-sm text-content-secondary self-center ml-2" layout>{count}</motion.span>
        )}
      </motion.div>
      {clickable && onClick && (
        <Button
          className="mt-1 h-auto self-start rounded px-0 py-0 text-xs font-normal text-brand hover:bg-transparent hover:underline"
          onClick={onClick}
          type="button"
          variant="ghost"
        >
          Inspect
        </Button>
      )}
    </div>
  );
}
