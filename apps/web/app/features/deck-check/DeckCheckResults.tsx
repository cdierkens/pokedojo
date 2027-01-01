import type { DecklistEntry, DecklistSection } from "@pokedojo/logic";

import { AlertCircle, CheckCircle2, XCircle } from "lucide-react";

export interface CardLegality {
  collectorNumber: string;
  count: number;
  error?: string;
  isExpandedLegal: boolean | null;
  isStandardLegal: boolean | null;
  name: string;
  regulationMark?: string;
  setCode: string;
}

export interface DeckCheckSummary {
  deckSizeValid: boolean;
  rotated: number;
  standardLegal: number;
  total: number;
  unknown: number;
}

export function CardRow({ card, entry }: { card?: CardLegality; entry: DecklistEntry }) {
  const status = card?.isStandardLegal;

  return (
    <div className="flex items-center gap-2 py-1 px-2 rounded hover:bg-surface-sunken/50 text-sm">
      <span className="w-5 text-right text-content-subtle font-mono">{entry.count}×</span>
      {status === true && <CheckCircle2 className="h-4 w-4 text-status-positive shrink-0" />}
      {status === false && <XCircle className="h-4 w-4 text-status-critical shrink-0" />}
      {status === null && <AlertCircle className="h-4 w-4 text-status-caution shrink-0" />}
      <span className={status === false ? "text-status-critical" : "text-foreground"}>
        {entry.name}
      </span>
      <span className="text-content-subtle text-xs ml-auto font-mono">
        {entry.ref.setCode} {entry.ref.collectorNumber}
      </span>
      {card?.regulationMark && (
        <span className="text-xs bg-surface-sunken px-1.5 py-0.5 rounded font-mono">
          {card.regulationMark}
        </span>
      )}
    </div>
  );
}

export function DeckCheckSummaryBar({ summary }: { summary: DeckCheckSummary }) {
  return (
    <div className="rounded-lg border border-border/50 bg-surface-raised p-4 mb-6">
      <div className="flex items-center gap-4 text-sm flex-wrap">
        <div className="flex items-center gap-1.5">
          <span className="text-content-subtle">{summary.total} cards</span>
        </div>
        <div className="flex items-center gap-1.5">
          <CheckCircle2 className="h-4 w-4 text-status-positive" />
          <span>{summary.standardLegal} legal</span>
        </div>
        {summary.rotated > 0 && (
          <div className="flex items-center gap-1.5">
            <XCircle className="h-4 w-4 text-status-critical" />
            <span>{summary.rotated} rotated</span>
          </div>
        )}
        {summary.unknown > 0 && (
          <div className="flex items-center gap-1.5">
            <AlertCircle className="h-4 w-4 text-status-caution" />
            <span>{summary.unknown} unknown</span>
          </div>
        )}
      </div>
      {!summary.deckSizeValid && (
        <p className="mt-2 text-sm text-status-critical font-medium">
          ✗ Deck has {summary.total} cards — Standard requires exactly 60.
        </p>
      )}
      {summary.deckSizeValid && summary.rotated === 0 && summary.unknown === 0 && (
        <p className="mt-2 text-sm text-status-positive font-medium">
          ✓ This deck is Standard-legal!
        </p>
      )}
      {summary.rotated > 0 && (
        <p className="mt-2 text-sm text-status-critical">
          {summary.rotated} card(s) have rotated out of Standard.
        </p>
      )}
    </div>
  );
}

export function SectionResults({
  cards,
  section,
}: {
  cards: readonly CardLegality[];
  section: DecklistSection;
}) {
  return (
    <div className="mb-6">
      <h3 className="text-sm font-semibold text-content-subtle uppercase tracking-wide mb-2">
        {section.type} ({section.declaredCount})
      </h3>
      <div className="space-y-1">
        {section.entries.map((entry, i) => {
          const card = cards.find(
            (c) =>
              c.setCode === entry.ref.setCode &&
              c.collectorNumber === entry.ref.collectorNumber &&
              c.name === entry.name,
          );
          return (
            <CardRow card={card} entry={entry} key={`${entry.ref.setCode}-${entry.ref.collectorNumber}-${i}`} />
          );
        })}
      </div>
    </div>
  );
}
