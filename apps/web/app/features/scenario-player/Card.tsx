import { cardImageUrl, isSelfHostedSetId, parseTcgdexCardId } from '@pokedojo/logic';
import { motion } from 'framer-motion';
import { useState } from 'react';

interface CardProps {
  cardId: string;
  className?: string;
  faceDown?: boolean;
  onClick?: () => void;
  size?: 'lg' | 'md' | 'sm' | 'xl';
}

export function Card({ cardId, className = '', faceDown = false, onClick, size = 'md' }: CardProps) {
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(false);

  const sizeClasses = {
    lg: 'w-24 aspect-[2.5/3.5]',
    md: 'w-16 aspect-[2.5/3.5]',
    sm: 'w-12 aspect-[2.5/3.5]',
    xl: 'w-[min(360px,85vw)] aspect-[2.5/3.5]',
  };

  if (faceDown) {
    return (
      <motion.div
        animate={{ rotateY: 0 }}
        className={`${sizeClasses[size]} rounded-lg bg-gradient-to-br from-brand to-brand/80 border-2 border-brand/50 shadow-lg ${className}`}
        initial={false}
      >
        <div className="w-full h-full flex items-center justify-center">
          <span className="text-white/50 text-xs font-bold">POKEMON</span>
        </div>
      </motion.div>
    );
  }

  if (error) {
    return (
      <motion.div
        className={`${sizeClasses[size]} rounded-lg bg-surface-sunken border-2 border-border/50 flex items-center justify-center ${className}`}
      >
        <span className="text-content-subtle text-xs">?</span>
      </motion.div>
    );
  }

  return (
    <motion.div
      className={`${sizeClasses[size]} relative rounded-lg overflow-hidden border-2 border-border/50 shadow-lg ${onClick ? 'cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface-base' : ''} ${className}`}
      onClick={onClick}
      onKeyDown={onClick ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } } : undefined}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      whileHover={onClick ? { scale: 1.05, zIndex: 10 } : { scale: 1.02, zIndex: 10 }}
      whileTap={onClick ? { scale: 0.98 } : {}}
    >
      <div className={`absolute inset-0 bg-gradient-to-br from-surface-raised to-surface-sunken ${loaded ? 'opacity-0' : 'opacity-100'} transition-opacity duration-200`} />
      <img
        alt={cardId}
        className="w-full h-full object-cover relative z-10"
        loading="lazy"
        onError={() => setError(true)}
        onLoad={() => setLoaded(true)}
        src={getCardImageUrl(cardId)}
      />
    </motion.div>
  );
}

function getCardImageUrl(cardId: string): string {
  // cardId format is TCGdex-style, e.g. "sv6-092", "sv04.5-091" or "swsh12-123".
  const parsed = parseTcgdexCardId(cardId);
  if (parsed === null) return '';
  if (isSelfHostedSetId(parsed.setId)) {
    return cardImageUrl(parsed.setId, parsed.localId);
  }
  // Legacy sets are not self-hosted; keep serving their TCGdex image.
  const group = parsed.setId.replace(/[0-9.]+$/, '');
  return `https://assets.tcgdex.net/en/${group}/${parsed.setId}/${parsed.localId}/high.webp`;
}
