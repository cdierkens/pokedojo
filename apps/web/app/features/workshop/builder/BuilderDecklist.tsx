import type { Decklist } from "@pokedojo/types";

import {
  cardImageUrlFromRef,
  copyCountForName,
  copyLimitForName,
  decrementPrintingAt,
  incrementPrintingAt,
  removePrintingAt,
} from "@pokedojo/logic";
import { Button, Callout, EmptyState, Image, Panel } from "@pokedojo/ui";
import { Effect } from "effect";
import { Minus, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { CardLink } from "~/features/card-detail/CardLink";
import { writeDecklistToClipboard } from "~/features/decklist/clipboard";

export interface BuilderDecklistProps {
  readonly copyText: string;
  readonly decklist: Decklist;
  readonly onChange: (decklist: Decklist) => void;
  readonly onPaste: () => void;
}

type CopyState = "copied" | "copying" | "error" | "idle";

export function BuilderDecklist({ copyText, decklist, onChange, onPaste }: BuilderDecklistProps) {
  const [copyState, setCopyState] = useState<CopyState>("idle");
  const copiedTimeoutRef = useRef<null | ReturnType<typeof setTimeout>>(null);

  useEffect(
    () => () => {
      if (copiedTimeoutRef.current !== null) clearTimeout(copiedTimeoutRef.current);
    },
    [],
  );

  const handleCopy = () => {
    if (copiedTimeoutRef.current !== null) clearTimeout(copiedTimeoutRef.current);
    setCopyState("copying");
    void Effect.runPromise(
      writeDecklistToClipboard(copyText).pipe(
        Effect.match({
          onFailure: () => setCopyState("error"),
          onSuccess: () => {
            setCopyState("copied");
            copiedTimeoutRef.current = setTimeout(() => setCopyState("idle"), 2_000);
          },
        }),
      ),
    );
  };

  const isEmpty = decklist.sections.every((section) => section.entries.length === 0);

  return (
    <Panel className="not-prose space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-content-primary">Decklist</h2>
        <div className="flex flex-wrap items-center gap-2">
          {copyState === "copied" ? (
            <span aria-live="polite" className="text-sm font-semibold text-status-positive">
              Copied
            </span>
          ) : null}
          <Button
            disabled={isEmpty}
            isLoading={copyState === "copying"}
            onClick={handleCopy}
            size="sm"
            type="button"
            variant="outline"
          >
            Copy list
          </Button>
          <Button onClick={onPaste} size="sm" type="button" variant="outline">
            Paste TCG Live list
          </Button>
        </div>
      </div>
      {copyState === "error" ? (
        <Callout title="Couldn't copy decklist" variant="critical">
          Your browser blocked clipboard access.
        </Callout>
      ) : null}
      {isEmpty ? (
        <EmptyState
          description="Search for a card by name, set, or number to add it, or paste a TCG Live list."
          title="No cards yet"
        />
      ) : (
        decklist.sections
          .map((section, sectionIndex) => ({ section, sectionIndex }))
          .filter(({ section }) => section.entries.length > 0)
          .map(({ section, sectionIndex }) => (
            <div className="space-y-2" key={section.type}>
              <h3 className="text-sm font-semibold uppercase tracking-wide text-content-secondary">{section.type}</h3>
              <ul className="space-y-2">
                {section.entries.map((entry, entryIndex) => {
                  const row = { entryIndex, sectionIndex };
                  const limit = copyLimitForName(entry.name);
                  const atLimit = limit !== null && copyCountForName(decklist, entry.name) >= limit;
                  const imageUrl = cardImageUrlFromRef(entry.ref);
                  return (
                    <li
                      className="flex flex-wrap items-center gap-3 rounded-lg border border-border/50 bg-surface-raised p-3"
                      key={`${sectionIndex}-${entryIndex}-${entry.ref.setCode}-${entry.ref.collectorNumber}`}
                    >
                      {imageUrl !== null ? (
                        <Image alt="" className="h-10 w-7 shrink-0 rounded-sm" loading="lazy" src={imageUrl} />
                      ) : null}
                      <div className="min-w-28 flex-1">
                        <CardLink cardRef={entry.ref} name={entry.name} />
                        <span className="block text-xs text-content-subtle">
                          {entry.ref.setCode} {entry.ref.collectorNumber}
                        </span>
                      </div>
                      <div className="ml-auto flex items-center gap-1">
                        <Button
                          aria-label={`Remove one ${entry.name}`}
                          onClick={() => onChange(decrementPrintingAt(decklist, row))}
                          size="sm"
                          type="button"
                          variant="outline"
                        >
                          <Minus className="h-4 w-4" />
                        </Button>
                        <span className="w-6 text-center text-sm font-semibold tabular-nums">{entry.count}</span>
                        <Button
                          aria-label={`Add one ${entry.name}`}
                          disabled={atLimit}
                          onClick={() => onChange(incrementPrintingAt(decklist, row).decklist)}
                          size="sm"
                          type="button"
                          variant="outline"
                        >
                          <Plus className="h-4 w-4" />
                        </Button>
                        <Button
                          aria-label={`Remove ${entry.name}`}
                          onClick={() => onChange(removePrintingAt(decklist, row))}
                          size="sm"
                          type="button"
                          variant="ghost"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))
      )}
    </Panel>
  );
}
