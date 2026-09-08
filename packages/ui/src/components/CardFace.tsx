import type { CardFace as CardFaceData } from "@pokedojo/logic";

import React from "react";

import { cn } from "../lib/utils";
import { CardFaceBody } from "./CardFaceBody";
import { Image } from "./Image";
import { Skeleton } from "./Skeleton";

export interface CardFaceProps extends React.HTMLAttributes<HTMLElement> {
  card: CardFaceData;
}

/**
 * A card rendered like a physical card: scanned image first, then the full
 * structured face (name, HP, types, stage, rule box, abilities, attacks,
 * weakness/resistance, retreat, and set/collector/rarity/regulation info).
 * The image is decorative (`alt=""`) because the text duplicates its content.
 */
export function CardFace({ card, className, ...props }: CardFaceProps) {
  return (
    <article className={cn("flex gap-4", className)} {...props}>
      <div className="shrink-0">
        {card.image ? (
          <Image
            alt=""
            className="h-56 w-40 rounded-xl border border-border overflow-hidden"
            loading="lazy"
            src={card.image}
          />
        ) : (
          <Skeleton className="h-56 w-40 rounded-lg" data-testid="card-face-placeholder" />
        )}
      </div>

      <CardFaceBody card={card} />
    </article>
  );
}
