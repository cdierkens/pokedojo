import type { CardFace as CardFaceData } from "@pokedojo/logic";

import React from "react";

import { cn } from "../lib/utils";
import { CardFaceBody } from "./CardFaceBody";
import { Image } from "./Image";
import { Skeleton } from "./Skeleton";

export interface CardPreviewProps extends React.HTMLAttributes<HTMLDivElement> {
  card: CardFaceData | null;
  status: CardPreviewStatus;
}

export type CardPreviewStatus = "error" | "idle" | "loading" | "success";

const CARD_IMAGE_CLASS_NAME = "aspect-[5/7] w-[min(300px,57vh,calc(100vw-2rem))] max-h-[80vh] overflow-hidden rounded-xl border border-border";

/**
 * Hover preview for card links: shows the card image at a legible size and
 * keeps full card text available to screen readers. Renders visible card text
 * when image art is missing.
 */
export function CardPreview({ card, className, status, ...props }: CardPreviewProps) {
  if (card !== null) {
    return (
      <div className={cn("flex flex-col gap-3", className)} {...props}>
        {card.image ? (
          <>
            <Image
              alt={card.name}
              className={CARD_IMAGE_CLASS_NAME}
              loading="lazy"
              src={card.image}
            />
            <CardFaceBody card={card} className="sr-only" />
          </>
        ) : (
          <CardFaceBody card={card} />
        )}
      </div>
    );
  }

  if (status === "idle" || status === "loading") {
    return (
      <div className={cn("space-y-3", className)} {...props}>
        <Skeleton className={CARD_IMAGE_CLASS_NAME} data-testid="card-preview-skeleton" />
      </div>
    );
  }

  return (
    <div className={cn("space-y-3", className)} {...props}>
      <p className="text-sm text-content-secondary">Couldn&apos;t load this card.</p>
    </div>
  );
}