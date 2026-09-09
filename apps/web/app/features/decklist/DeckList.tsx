import type { CardReference, Decklist, DecklistEntry, DecklistSection } from "@pokedojo/types";

import { cardImageUrlFromRef } from "@pokedojo/logic";
import { Badge, EmptyState, Image } from "@pokedojo/ui";

import { CardLink } from "../card-detail/CardLink";

const SECTION_LABELS: Record<DecklistSection["type"], string> = {
  Energy: "Energy",
  Pokémon: "Pokémon",
  Trainer: "Trainer",
};

export interface DeckListProps {
  decklist: Decklist;
}

/**
 * Visual decklist: sections of count + thumbnail + CardLink (hover preview).
 * Thumbnails are derived as pure URLs from each ref — no fetch. Legacy rows
 * (no self-hosted image) render count + name without a thumbnail; hover preview
 * still works via CardLink's lazy fetch.
 */
export function DeckList({ decklist }: DeckListProps) {
  if (decklist.sections.every((section) => section.entries.length === 0)) {
    return <EmptyState description="This decklist has no cards yet." title="No cards" />;
  }
  return (
    <div className="not-prose space-y-6">
      {decklist.sections.map((section) => (
        <DeckListSection key={section.type} section={section} />
      ))}
    </div>
  );
}

function DeckListRow({ entry }: { entry: DecklistEntry }) {
  const imageUrl = cardImageUrlFromRef(entry.ref);
  return (
    <li className="flex items-center gap-3 py-1">
      <span className="w-8 shrink-0 text-right text-sm font-semibold tabular-nums text-content-secondary">
        {entry.count}
      </span>
      {imageUrl !== null ? (
        <Image alt="" className="h-10 w-7 shrink-0 rounded-sm" loading="lazy" src={imageUrl} />
      ) : null}
      <CardLink cardRef={entry.ref} name={entry.name} />
    </li>
  );
}

function DeckListSection({ section }: { section: DecklistSection }) {
  const total = section.entries.reduce((sum, entry) => sum + entry.count, 0);
  return (
    <section className="space-y-2">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-content-primary">
        {SECTION_LABELS[section.type]}
        <Badge variant="secondary">{total}</Badge>
      </h3>
      <ul className="space-y-1">
        {section.entries.map((entry) => (
          <DeckListRow entry={entry} key={entryKey(entry.ref)} />
        ))}
      </ul>
    </section>
  );
}

function entryKey(ref: CardReference): string {
  return `${ref.setCode}-${ref.collectorNumber}`;
}
