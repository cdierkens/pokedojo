import { motion } from 'framer-motion';
import { useState } from 'react';

interface CardProps {
  cardId: string;
  size?: 'sm' | 'md' | 'lg';
  faceDown?: boolean;
  className?: string;
  onClick?: () => void;
}

function getCardImageUrl(cardId: string): string {
  const parts = cardId.split('-');
  const setId = parts[0];
  const num = parts[parts.length - 1];
  const setGroup = setId.startsWith('sv') ? 'sv' : setId.replace(/[0-9.]/g, '');
  return `https://assets.tcgdex.net/en/${setGroup}/${setId}/${num}/high.webp`;
}

export function Card({ cardId, size = 'md', faceDown = false, className = '', onClick }: CardProps) {
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(false);

  const sizeClasses = {
    sm: 'w-12 h-16',
    md: 'w-16 h-22',
    lg: 'w-24 h-33',
    xl: 'w-[min(360px,85vw)] h-[min(495px,85vh)]',
  };

  if (faceDown) {
    return (
      <motion.div
        layout
        className={`${sizeClasses[size]} rounded-lg bg-gradient-to-br from-brand to-brand/80 border-2 border-brand/50 shadow-lg ${className}`}
        initial={false}
        animate={{ rotateY: 0 }}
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
        layout
        className={`${sizeClasses[size]} rounded-lg bg-surface-200 border-2 border-border/50 flex items-center justify-center ${className}`}
      >
        <span className="text-content-muted text-xs">?</span>
      </motion.div>
    );
  }

  return (
    <motion.div
      layout
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      className={`${sizeClasses[size]} relative rounded-lg overflow-hidden border-2 border-border/50 shadow-lg ${onClick ? 'cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface-base' : ''} ${className}`}
      whileHover={onClick ? { scale: 1.05, zIndex: 10 } : { scale: 1.02, zIndex: 10 }}
      whileTap={onClick ? { scale: 0.98 } : {}}
      onClick={onClick}
      onKeyDown={onClick ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } } : undefined}
    >
      <div className={`absolute inset-0 bg-gradient-to-br from-surface-raised to-surface-sunken ${loaded ? 'opacity-0' : 'opacity-100'} transition-opacity duration-200`} />
      <img
        src={getCardImageUrl(cardId)}
        alt={cardId}
        className="w-full h-full object-cover relative z-10"
        onLoad={() => setLoaded(true)}
        onError={() => setError(true)}
        loading="lazy"
      />
    </motion.div>
  );
}
