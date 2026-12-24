import type { CardFunctionResult } from "@pokedojo/logic";
import type { Decklist } from "@pokedojo/types";

import { cardImageUrlFromRef, copyCountForName, copyLimitForName, sectionForCategory } from "@pokedojo/logic";
import { Badge, Button, CardFace, Image } from "@pokedojo/ui";
import { Plus } from "lucide-react";
import { useState } from "react";

export interface BuilderResultListProps {
  readonly draftDecklist: Decklist;
  readonly onAdd: (result: CardFunctionResult) => void;
  readonly results: readonly CardFunctionResult[];
}

export function BuilderResultList({ draftDecklist, onAdd, results }: BuilderResultListProps) {
  const [expandedId, setExpandedId] = useState<null | string>(null);
  return (
    <ul className="space-y-2">
      {results.map((result) => {
        const reason = addDisabledReason(result, draftDecklist);
        const primary = result.matchedEntries.find((entry) => entry.primary) ?? result.matchedEntries[0];
        const imageUrl =
          result.card.image ?? (result.printing.ref === null ? null : cardImageUrlFromRef(result.printing.ref));
        const typeLine = [result.stage ?? result.card.trainerType ?? result.category, result.card.types?.join("/")]
          .filter((value): value is string => value !== null && value !== undefined && value !== "")
          .join(" · ");
        return (
          <li className="rounded-lg border border-border/50 bg-surface-raised p-3" key={result.cardId}>
            <div className="flex items-start gap-3">
              {imageUrl !== null ? (
                <Image alt="" className="h-14 w-10 shrink-0 rounded-sm" loading="lazy" src={imageUrl} />
              ) : null}
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-semibold text-content-primary">{result.name}</span>
                  {result.printing.liveCode && result.printing.collectorNumber ? (
                    <Badge variant="secondary">
                      {result.printing.liveCode} {result.printing.collectorNumber}
                    </Badge>
                  ) : null}
                  {result.card.rarity ? (
                    <span className="text-xs text-content-subtle">{result.card.rarity}</span>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-content-subtle">
                  {typeLine !== "" ? <span>{typeLine}</span> : null}
                  {primary ? (
                    <Badge variant="brand">
                      ★ {primary.function}
                      {primary.target ? ` → ${primary.target}` : ""}
                    </Badge>
                  ) : null}
                  {result.playRate > 0 ? (
                    <span>in ~{Math.round(result.playRate * 100)}% of decks</span>
                  ) : null}
                </div>
                {reason !== null ? <p className="text-xs text-content-subtle">{reason}</p> : null}
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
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
                <Button
                  aria-expanded={expandedId === result.cardId}
                  aria-label={`${expandedId === result.cardId ? "Hide" : "Show"} details for ${result.name} ${result.printing.liveCode ?? ""} ${result.printing.collectorNumber ?? ""}`}
                  onClick={() => setExpandedId((current) => (current === result.cardId ? null : result.cardId))}
                  size="sm"
                  type="button"
                  variant="ghost"
                >
                  {expandedId === result.cardId ? "Hide" : "Details"}
                </Button>
              </div>
            </div>
            {expandedId === result.cardId ? (
              <div className="mt-3 border-t border-border/50 pt-3">
                <CardFace card={{ ...result.card, image: imageUrl }} zoomOnHover />
              </div>
            ) : null}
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
