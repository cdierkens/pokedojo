import type { CardFace, CardReference } from "@pokedojo/logic";
import type { Decklist } from "@pokedojo/types";

import { cardImageUrlFromRef } from "@pokedojo/logic";
import { Badge, EmptyState, formatCardSetLine, Image } from "@pokedojo/ui";

import { cardCacheKey } from "../card-detail/card-cache";
import { CardLink } from "../card-detail/CardLink";

const SECTION_LABELS: Record<Decklist["sections"][number]["type"], string> = {
  Energy: "Energy",
  Pokémon: "Pokémon",
  Trainer: "Trainer",
};

export interface DeckListProps {
  cards?: Readonly<Record<string, CardFace>>;
  decklist: Decklist;
}

/**
 * Visual decklist: sections of count + thumbnail + CardLink (hover preview).
 * Thumbnails are derived as pure URLs from each ref — no fetch. Legacy rows
 * (no self-hosted image) render count + name without a thumbnail; hover preview
 * still works via CardLink's lazy fetch.
 *
 * When `cards` is provided (resolved server-side or via bulk route), each row
 * renders a footer line: "Ascended Heroes · 016 · Common · H".
 */
export function DeckList({ cards, decklist }: DeckListProps) {
  if (decklist.sections.every((section) => section.entries.length === 0)) {
    return <EmptyState description="This decklist has no cards yet." title="No cards" />;
  }
  return (
    <div className="not-prose space-y-5">
      {decklist.sections.map((section) => (
        <DeckListSection cards={cards} key={section.type} section={section} />
      ))}
    </div>
  );
}

function DeckListRow({ card, entry }: { card?: CardFace; entry: Decklist["sections"][number]["entries"][number]; }) {
  const imageUrl = cardImageUrlFromRef(entry.ref);
  return (
    <li className="flex items-center gap-2">
      <span className="w-6 shrink-0 text-right text-sm font-semibold tabular-nums text-content-secondary">
        {entry.count}
      </span>
      {imageUrl !== null ? (
        <Image alt="" className="h-9 w-6 shrink-0 rounded-sm" loading="lazy" src={imageUrl} />
      ) : null}
      <div className="min-w-0 flex-1">
        <CardLink card={card} cardRef={entry.ref} name={entry.name} />
        {card ? (
          <span className="block text-xs text-content-subtle">{formatCardSetLine(card)}</span>
        ) : null}
      </div>
    </li>
  );
}

function DeckListSection({
  cards,
  section,
}: { cards?: Readonly<Record<string, CardFace>>; section: Decklist["sections"][number]; }) {
  const total = section.entries.reduce((sum, entry) => sum + entry.count, 0);
  return (
    <section className="space-y-1.5">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-content-primary">
        {SECTION_LABELS[section.type]}
        <Badge variant="secondary">{total}</Badge>
      </h3>
      <ul className="space-y-0.5">
        {section.entries.map((entry) => (
          <DeckListRow card={cards?.[cardCacheKey(entry.ref)]} entry={entry} key={entryKey(entry.ref)} />
        ))}
      </ul>
    </section>
  );
}

function entryKey(ref: CardReference): string {
  return `${ref.setCode}-${ref.collectorNumber}`;
}
