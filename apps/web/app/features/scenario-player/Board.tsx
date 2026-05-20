import type { BoardState } from '@pokedojo/types';
import { CardZone } from './CardZone.js';
import { Card } from './Card.js';

interface BoardProps {
  playerBoard: BoardState;
  opponentBoard: BoardState;
  opponentHandCount: number;
  onDiscardInspect?: (owner: 'player' | 'opponent') => void;
  onCardClick?: (cardId: string) => void;
}

export function Board({ playerBoard, opponentBoard, opponentHandCount, onDiscardInspect, onCardClick }: BoardProps) {
  return (
    <div className="w-full max-w-4xl mx-auto select-none">
      <div className="mb-4 pb-4 border-b border-border/50">
        <div className="grid grid-cols-3 gap-4">
          <div className="flex flex-col items-center">
            <span className="text-xs text-content-muted uppercase tracking-wider">Prizes</span>
            <span className="text-2xl font-bold text-content-secondary">{opponentBoard.prizes}</span>
          </div>

          <div className="flex flex-col items-center gap-2">
            <span className="text-xs text-content-muted uppercase tracking-wider">Bench</span>
            <div className="flex gap-1 flex-wrap">
              {opponentBoard.bench.map(id => (
                <Card key={id} cardId={id} size="md" onClick={() => onCardClick?.(id)} />
              ))}
              {Array.from({ length: Math.max(0, 5 - opponentBoard.bench.length) }).map((_, i) => (
                <div key={`empty-${i}`} className="w-16 h-22 rounded-lg border-2 border-dashed border-border/30" />
              ))}
            </div>
            <div className="mt-2">
              <span className="text-xs text-content-muted uppercase tracking-wider">Active</span>
              <div className="mt-1">
                <Card cardId={opponentBoard.active} size="lg" onClick={() => onCardClick?.(opponentBoard.active)} />
              </div>
            </div>
          </div>

          <div className="flex flex-col items-end gap-2">
            <span className="text-sm text-content-secondary">Hand: {opponentHandCount}</span>
            <CardZone label="" cardIds={[]} count={opponentBoard.deckCount} />
            <CardZone
              label="Discard"
              cardIds={opponentBoard.discard.slice(0, 3)}
              clickable
              onClick={() => onDiscardInspect?.('opponent')}
            />
          </div>
        </div>
      </div>

      <div>
        <div className="grid grid-cols-3 gap-4">
          <div className="flex flex-col items-center">
            <span className="text-xs text-content-muted uppercase tracking-wider">Prizes</span>
            <span className="text-2xl font-bold text-brand">{playerBoard.prizes}</span>
          </div>

          <div className="flex flex-col items-center gap-2">
            <div className="mb-2">
              <span className="text-xs text-content-muted uppercase tracking-wider">Active</span>
              <div className="mt-1">
                <Card cardId={playerBoard.active} size="lg" onClick={() => onCardClick?.(playerBoard.active)} />
              </div>
            </div>
            <span className="text-xs text-content-muted uppercase tracking-wider">Bench</span>
            <div className="flex gap-1 flex-wrap">
              {playerBoard.bench.map(id => (
                <Card key={id} cardId={id} size="md" onClick={() => onCardClick?.(id)} />
              ))}
              {Array.from({ length: Math.max(0, 5 - playerBoard.bench.length) }).map((_, i) => (
                <div key={`empty-${i}`} className="w-16 h-22 rounded-lg border-2 border-dashed border-border/30" />
              ))}
            </div>
          </div>

          <div className="flex flex-col items-end gap-2">
            <CardZone label="" cardIds={[]} count={playerBoard.deckCount} />
            <CardZone
              label="Discard"
              cardIds={playerBoard.discard.slice(0, 3)}
              clickable
              onClick={() => onDiscardInspect?.('player')}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
