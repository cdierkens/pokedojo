import type { CardFace as CardFaceData, CardReference } from "@pokedojo/logic";
import type { ReactNode } from "react";

import { CardPreview, HoverCard } from "@pokedojo/ui";
import { Link } from "react-router";

import { useCardFace } from "./useCardFace";

export interface CardLinkProps {
  /** Prefetched card face — skips the lazy fetch entirely. */
  card?: CardFaceData;
  /** Card identity (set code + collector number). */
  cardRef: CardReference;
  /** Overrides the inline label (defaults to the card name). Compose count/thumbnail here. */
  children?: ReactNode;
  /** Display name used when the face isn't resolved yet. */
  name?: string;
}

/**
 * Inline link to a card detail page with an accessible card hover preview. The link
 * is a thin container: pass count/thumbnail via `children`. Hover opens a
 * CardPreview (lazy-fetched via useCardFace when no prefetched face is given);
 * click navigates to /cards/:setCode/:collectorNumber.
 */
export function CardLink({ card, cardRef, children, name }: CardLinkProps) {
  const label = children ?? name ?? card?.name ?? `${cardRef.setCode} ${cardRef.collectorNumber}`;

  return (
    <HoverCard closeDelay={0} delay={50}>
      <HoverCard.Trigger>
        <Link
          className="text-status-info hover:underline"
          to={`/cards/${cardRef.setCode}/${cardRef.collectorNumber}`}
        >
          {label}
        </Link>
      </HoverCard.Trigger>
      <HoverCard.Content maxWidthClassName="max-w-none" placement="right">
        <CardLinkPreview card={card} cardRef={cardRef} />
      </HoverCard.Content>
    </HoverCard>
  );
}

function CardLinkPreview({ card, cardRef }: { card?: CardFaceData; cardRef: CardReference }) {
  if (card !== undefined) {
    return <CardPreview card={card} status="success" />;
  }
  return <LazyCardPreview cardRef={cardRef} />;
}

function LazyCardPreview({ cardRef }: { cardRef: CardReference }) {
  const { card, status } = useCardFace(cardRef);
  return <CardPreview card={card} status={status} />;
}