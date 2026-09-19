import type { CardFace as CardFaceData } from "@pokedojo/logic";

import React from "react";

import { cn } from "../lib/utils";
import { CardFaceBody } from "./CardFaceBody";
import { CardPreview } from "./CardPreview";
import { HoverCard } from "./HoverCard";
import { Image } from "./Image";
import { Skeleton } from "./Skeleton";

export interface CardFaceProps extends React.HTMLAttributes<HTMLElement> {
  card: CardFaceData;
  /** Hover/focus on the thumbnail opens a legible `CardPreview` zoom. */
  zoomOnHover?: boolean;
}

/**
 * A card rendered like a physical card: scanned image first, then the full
 * structured face (name, HP, types, stage, rule box, abilities, attacks,
 * weakness/resistance, retreat, and set/collector/rarity/regulation info).
 * The image is decorative (`alt=""`) because the text duplicates its content.
 */
export function CardFace({ card, className, zoomOnHover = false, ...props }: CardFaceProps) {
  const image = card.image ? (
    <Image
      alt=""
      className="h-56 w-40 rounded-xl border border-border overflow-hidden"
      loading="lazy"
      src={card.image}
    />
  ) : (
    <Skeleton className="h-56 w-40 rounded-lg" data-testid="card-face-placeholder" />
  );

  return (
    <article className={cn("flex gap-4", className)} {...props}>
      {zoomOnHover && card.image ? (
        <HoverCard closeDelay={0} delay={50}>
          <HoverCard.Trigger>
            <div
              aria-label={`Zoom ${card.name}`}
              className="shrink-0 cursor-zoom-in rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              role="button"
              tabIndex={0}
            >
              {image}
            </div>
          </HoverCard.Trigger>
          <HoverCard.Content maxWidthClassName="max-w-none" placement="right">
            <CardPreview card={card} status="success" />
          </HoverCard.Content>
        </HoverCard>
      ) : (
        <div className="shrink-0">{image}</div>
      )}

      <CardFaceBody card={card} />
    </article>
  );
}
