import type { BoardState } from '@pokedojo/types';

import { AnimatePresence, motion } from 'framer-motion';

import { Card } from './Card.js';
import { CardZone } from './CardZone.js';
import { HandViewer } from './HandViewer.js';

interface BoardProps {
  onCardClick?: (cardId: string) => void;
  onDiscardInspect?: (owner: 'opponent' | 'player') => void;
  opponentBoard: BoardState;
  opponentHandCount: number;
  playerBoard: BoardState;
}

export function Board({ onCardClick, onDiscardInspect, opponentBoard, opponentHandCount, playerBoard }: BoardProps) {
  return (
    <div className="w-full max-w-6xl mx-auto select-none">
      <div className="mb-4 pb-4 border-b border-border/50">
        <div className="grid grid-cols-3 gap-4">
          <div className="flex flex-col items-center">
            <span className="text-xs text-content-subtle uppercase tracking-wider">Prizes</span>
            <span className="text-2xl font-bold text-content-secondary">{opponentBoard.prizes}</span>
          </div>

          <div className="flex flex-col items-center gap-2">
            <span className="text-xs text-content-subtle uppercase tracking-wider">Bench</span>
            <motion.div className="flex gap-1.5 flex-nowrap overflow-x-auto pb-1" layout>
              <AnimatePresence mode="popLayout">
                {opponentBoard.bench.map(id => (
                  <motion.div
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, transition: { duration: 0.15 }, x: 20 }}
                    initial={{ opacity: 0, x: -20 }}
                    key={id}
                    layout
                    transition={{ damping: 25, stiffness: 300, type: 'spring' }}
                  >
                    <Card cardId={id} onClick={() => onCardClick?.(id)} size="sm" />
                  </motion.div>
                ))}
              </AnimatePresence>
              {Array.from({ length: Math.max(0, 5 - opponentBoard.bench.length) }).map((_, i) => (
                <div className="w-12 aspect-[2.5/3.5] rounded-lg border-2 border-dashed border-border/30 shrink-0" key={`empty-${i}`} />
              ))}
            </motion.div>
            <div className="mt-2">
              <span className="text-xs text-content-subtle uppercase tracking-wider">Active</span>
              <div className="mt-1">
                <Card cardId={opponentBoard.active} onClick={() => onCardClick?.(opponentBoard.active)} size="lg" />
              </div>
            </div>
          </div>

          <div className="flex flex-col items-end gap-2">
            <span className="text-sm text-content-secondary">Hand: {opponentHandCount}</span>
            <CardZone cardIds={[]} count={opponentBoard.deckCount} label="" />
            <CardZone
              cardIds={opponentBoard.discard.slice(0, 3)}
              clickable
              label="Discard"
              onClick={() => onDiscardInspect?.('opponent')}
            />
          </div>
        </div>
      </div>

      <div>
        <div className="grid grid-cols-3 gap-4">
          <div className="flex flex-col items-center">
            <span className="text-xs text-content-subtle uppercase tracking-wider">Prizes</span>
            <span className="text-2xl font-bold text-brand">{playerBoard.prizes}</span>
          </div>

          <div className="flex flex-col items-center gap-2">
            <div className="mb-2">
              <span className="text-xs text-content-subtle uppercase tracking-wider">Active</span>
              <div className="mt-1">
                <Card cardId={playerBoard.active} onClick={() => onCardClick?.(playerBoard.active)} size="lg" />
              </div>
            </div>
            <span className="text-xs text-content-subtle uppercase tracking-wider">Bench</span>
            <motion.div className="flex gap-1.5 flex-nowrap overflow-x-auto pb-1" layout>
              <AnimatePresence mode="popLayout">
                {playerBoard.bench.map(id => (
                  <motion.div
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, transition: { duration: 0.15 }, x: 20 }}
                    initial={{ opacity: 0, x: -20 }}
                    key={id}
                    layout
                    transition={{ damping: 25, stiffness: 300, type: 'spring' }}
                  >
                    <Card cardId={id} onClick={() => onCardClick?.(id)} size="sm" />
                  </motion.div>
                ))}
              </AnimatePresence>
              {Array.from({ length: Math.max(0, 5 - playerBoard.bench.length) }).map((_, i) => (
                <div className="w-12 aspect-[2.5/3.5] rounded-lg border-2 border-dashed border-border/30 shrink-0" key={`empty-${i}`} />
              ))}
            </motion.div>
          </div>

          <div className="flex flex-col items-end gap-2">
            <HandViewer
              cardIds={playerBoard.hand}
              onCardClick={onCardClick ?? (() => {})}
            />
            <CardZone cardIds={[]} count={playerBoard.deckCount} label="" />
            <CardZone
              cardIds={playerBoard.discard.slice(0, 3)}
              clickable
              label="Discard"
              onClick={() => onDiscardInspect?.('player')}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
