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

/**
 * Compact card preview for hover popovers: a small decorative image on top and
 * the full card text below (reuses CardFaceBody). Renders a skeleton while
 * loading and an inline informative error on failure. The error state is
 * non-interactive because CardPreview renders inside a tooltip, whose portalled
 * content is unreachable by mouse or keyboard.
 */
export function CardPreview({ card, className, status, ...props }: CardPreviewProps) {
  if (card !== null) {
    return (
      <div className={cn("flex flex-col gap-3", className)} {...props}>
        {card.image ? (
          <Image
            alt=""
            className="h-40 w-28 self-start rounded-xl border border-border overflow-hidden"
            loading="lazy"
            src={card.image}
          />
        ) : null}
        <CardFaceBody card={card} />
      </div>
    );
  }

  if (status === "idle" || status === "loading") {
    return (
      <div className={cn("space-y-3", className)} {...props}>
        <Skeleton className="h-40 w-28 rounded-lg" data-testid="card-preview-skeleton" />
        <Skeleton className="h-4 w-2/3 rounded" />
        <Skeleton className="h-4 w-full rounded" />
        <Skeleton className="h-4 w-full rounded" />
      </div>
    );
  }

  return (
    <div className={cn("space-y-3", className)} {...props}>
      <p className="text-sm text-content-secondary">Couldn&apos;t load this card.</p>
    </div>
  );
}