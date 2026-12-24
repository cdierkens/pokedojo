import type { CardFunctionResult } from "@pokedojo/logic";
import type { Decklist } from "@pokedojo/types";

import { copyCountForName, copyLimitForName, sectionForCategory } from "@pokedojo/logic";
import { Badge, Button, CardFace } from "@pokedojo/ui";
import { Plus } from "lucide-react";

export interface BuilderResultListProps {
  readonly draftDecklist: Decklist;
  readonly onAdd: (result: CardFunctionResult) => void;
  readonly results: readonly CardFunctionResult[];
}

export function BuilderResultList({ draftDecklist, onAdd, results }: BuilderResultListProps) {
  return (
    <ul className="space-y-3">
      {results.map((result) => {
        const reason = addDisabledReason(result, draftDecklist);
        const primary = result.matchedEntries.find((entry) => entry.primary) ?? result.matchedEntries[0];
        return (
          <li
            className="rounded-xl border border-border/50 bg-surface-raised p-5"
            key={result.cardId}
          >
            <CardFace card={result.card} zoomOnHover />
            <div className="mt-3 flex items-start justify-between gap-3">
              <div className="flex flex-wrap gap-2">
                {primary ? (
                  <Badge variant="brand">
                    ★ {primary.function}
                    {primary.target ? ` → ${primary.target}` : ""}
                  </Badge>
                ) : null}
                {result.printing.liveCode && result.printing.collectorNumber ? (
                  <Badge variant="secondary">
                    {result.printing.liveCode} {result.printing.collectorNumber}
                  </Badge>
                ) : null}
                {result.card.rarity ? <Badge variant="secondary">{result.card.rarity}</Badge> : null}
                {result.playRate > 0 ? (
                  <span className="text-sm text-content-subtle">
                    in ~{Math.round(result.playRate * 100)}% of decks
                  </span>
                ) : null}
              </div>
              <Button
                aria-label={`Add ${result.name} ${result.printing.liveCode ?? ""} ${result.printing.collectorNumber ?? ""}`}
                disabled={reason !== null}
                onClick={() => onAdd(result)}
                size="sm"
                type="button"
              >
                <Plus className="h-4 w-4" />
                Add
              </Button>
            </div>
            {reason !== null ? <p className="mt-2 text-sm text-content-subtle">{reason}</p> : null}
          </li>
        );
      })}
    </ul>
  );
}

function addDisabledReason(result: CardFunctionResult, draftDecklist: Decklist): null | string {
  if (!result.printing.addable) {
    return result.printing.unaddableReason === "missing-live-code"
      ? "Missing set code"
      : result.printing.unaddableReason === "missing-collector-number"
        ? "Missing collector number"
        : "Collector number not supported by decklist export";
  }
  if (sectionForCategory(result.category) === null) return "Unsupported card category";
  const limit = copyLimitForName(result.name);
  if (limit !== null && copyCountForName(draftDecklist, result.name) >= limit) {
    return `${String(limit)}-copy limit reached`;
  }
  return null;
}
