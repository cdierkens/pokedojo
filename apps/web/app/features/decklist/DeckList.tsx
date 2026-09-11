import type { CardFace, CardReference } from "@pokedojo/logic";
import type { Decklist } from "@pokedojo/types";

import { cardImageUrlFromRef, serializeDecklist } from "@pokedojo/logic";
import { Badge, Button, Callout, EmptyState, formatCardSetLine, Image, Panel } from "@pokedojo/ui";
import { Data, Effect } from "effect";
import { useEffect, useRef, useState } from "react";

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

type CopyState = "copied" | "copying" | "error" | "idle";

class ClipboardUnavailableError extends Data.TaggedError("ClipboardUnavailableError")<{
  readonly reason: "unavailable";
}> {}

class ClipboardWriteError extends Data.TaggedError("ClipboardWriteError")<{
  readonly message: string;
}> {}

const writeDecklistToClipboard = (
  text: string,
): Effect.Effect<void, ClipboardUnavailableError | ClipboardWriteError> =>
  Effect.gen(function* () {
    if (typeof navigator === "undefined" || navigator.clipboard === undefined) {
      return yield* Effect.fail(new ClipboardUnavailableError({ reason: "unavailable" }));
    }

    const clipboard = navigator.clipboard;
    return yield* Effect.tryPromise({
      catch: (cause) => new ClipboardWriteError({ message: String(cause) }),
      try: () => clipboard.writeText(text),
    });
  });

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
  const [copyState, setCopyState] = useState<CopyState>("idle");
  const copiedTimeoutRef = useRef<null | ReturnType<typeof setTimeout>>(null);
  const decklistText = serializeDecklist(decklist);

  useEffect(() => {
    return () => {
      if (copiedTimeoutRef.current !== null) {
        clearTimeout(copiedTimeoutRef.current);
      }
    };
  }, []);

  if (decklist.sections.every((section) => section.entries.length === 0)) {
    return <EmptyState description="This decklist has no cards yet." title="No cards" />;
  }

  const clearCopiedTimeout = () => {
    if (copiedTimeoutRef.current !== null) {
      clearTimeout(copiedTimeoutRef.current);
      copiedTimeoutRef.current = null;
    }
  };

  const handleCopy = () => {
    clearCopiedTimeout();
    setCopyState("copying");
    void Effect.runPromise(
      writeDecklistToClipboard(decklistText).pipe(
        Effect.match({
          onFailure: () => {
            clearCopiedTimeout();
            setCopyState("error");
          },
          onSuccess: () => {
            setCopyState("copied");
            clearCopiedTimeout();
            copiedTimeoutRef.current = setTimeout(() => setCopyState("idle"), 2_000);
          },
        }),
      ),
    );
  };

  return (
    <Panel className="not-prose space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-content-primary">Decklist</h2>
        <div className="flex items-center gap-3">
          {copyState === "copied" ? (
            <span aria-live="polite" className="text-sm font-semibold text-status-positive">
              Copied
            </span>
          ) : null}
          <Button isLoading={copyState === "copying"} onClick={handleCopy} size="sm" type="button" variant="outline">
            Copy list
          </Button>
        </div>
      </div>
      {copyState === "error" ? (
        <Callout title="Couldn't copy decklist" variant="critical">
          Your browser blocked clipboard access.
        </Callout>
      ) : null}
      {decklist.sections.map((section) => (
        <DeckListSection cards={cards} key={section.type} section={section} />
      ))}
    </Panel>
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
