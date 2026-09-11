import type { CardFace as CardFaceData } from "@pokedojo/logic";
import type { ReactNode } from "react";

import { markdownCardRefKey, parseMarkdownCardRef } from "~/features/decklist/extractDecklistRefs";

import { CardLink } from "./CardLink";

export interface ArticleCardLinkProps {
  cards: Record<string, CardFaceData>;
  children?: ReactNode;
  ref?: string;
}

export function ArticleCardLink({ cards, children, ref: rawRef }: ArticleCardLinkProps) {
  const cardRef = parseMarkdownCardRef(rawRef ?? "");
  if (cardRef === null) {
    return <>{children ?? rawRef}</>;
  }

  const card = cards[markdownCardRefKey(cardRef)];

  return (
    <CardLink card={card} cardRef={cardRef}>
      {children}
    </CardLink>
  );
}
