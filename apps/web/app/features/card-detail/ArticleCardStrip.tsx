import type { CardFace as CardFaceData } from "@pokedojo/logic";

import { cardImageUrlFromRef } from "@pokedojo/logic";
import { Image } from "@pokedojo/ui";

import { markdownCardRefKey, parseCardStripRefs } from "~/features/decklist/extractDecklistRefs";

import { CardLink } from "./CardLink";

export interface ArticleCardStripProps {
  cards: Record<string, CardFaceData>;
  refs?: string;
}

/**
 * Row of large card images for the top of a deck guide. Each image is a
 * CardLink, so hover shows the card text and click opens the card page.
 */
export function ArticleCardStrip({ cards, refs: rawRefs }: ArticleCardStripProps) {
  const refs = parseCardStripRefs(rawRefs ?? "");
  if (refs.length === 0) return null;

  return (
    <ul className="not-prose my-6 flex flex-wrap justify-center gap-4">
      {refs.map((cardRef) => {
        const key = markdownCardRefKey(cardRef);
        const card = cards[key];
        const name = card?.name ?? `${cardRef.setCode} ${cardRef.collectorNumber}`;
        const imageUrl = card?.image ?? cardImageUrlFromRef(cardRef);
        return (
          <li className="w-36 sm:w-44" key={key}>
            <CardLink card={card} cardRef={cardRef} name={name}>
              {imageUrl !== null ? (
                <Image
                  alt={name}
                  className="aspect-[5/7] w-full rounded-lg border border-border shadow-md"
                  loading="eager"
                  src={imageUrl}
                />
              ) : (
                name
              )}
            </CardLink>
          </li>
        );
      })}
    </ul>
  );
}
