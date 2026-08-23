import type { CardFace as CardFaceData } from "@pokedojo/logic";

import React from "react";

import { cn } from "../lib/utils";
import { Badge } from "./Badge";
import { Skeleton } from "./Skeleton";
import { H3, Subtle } from "./Typography";

export interface CardFaceProps extends React.HTMLAttributes<HTMLElement> {
  card: CardFaceData;
}

/**
 * A card rendered like a physical card: scanned image first, then the full
 * structured face (name, HP, types, stage, rule box, abilities, attacks,
 * weakness/resistance, retreat, and set/collector/rarity/regulation info).
 */
export function CardFace({ card, className, ...props }: CardFaceProps) {
  return (
    <article className={cn("flex gap-4", className)} {...props}>
      <div className="shrink-0">
        {card.image ? (
          <img
            alt={card.name}
            className="h-56 w-40 rounded-lg border border-border object-contain"
            loading="lazy"
            src={card.image}
          />
        ) : (
          <Skeleton className="h-56 w-40 rounded-lg" data-testid="card-face-placeholder" />
        )}
      </div>

      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <H3 className="border-0 pb-0 text-xl">{card.name}</H3>
          {card.suffix ? <Badge variant="brand">{card.suffix}</Badge> : null}
        </div>

        {card.hp !== null || (card.types?.length ?? 0) > 0 || card.stage !== null ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-content-secondary">
            {card.hp !== null ? <span>HP {card.hp}</span> : null}
            {card.types?.map((t) => (
              <Badge key={t} variant="secondary">{t}</Badge>
            ))}
            {card.stage ? <span>{card.stage}</span> : null}
          </div>
        ) : null}

        {card.abilities?.map((a, i) => (
          <div className="text-sm" key={`${a.name}-${i}`}>
            <span className="font-semibold text-content-primary">{a.name}</span>
            {a.effect ? <span className="text-content-secondary"> — {a.effect}</span> : null}
          </div>
        ))}

        {card.attacks?.map((a, i) => (
          <div className="text-sm" key={`${a.name}-${i}`}>
            <div className="flex items-center gap-2">
              <span className="font-semibold text-content-primary">{a.name}</span>
              {a.damage ? <Badge variant="outline">{a.damage}</Badge> : null}
            </div>
            {a.cost && a.cost.length > 0 ? (
              <div className="mt-1 flex flex-wrap gap-1">
                {a.cost.map((c, j) => (
                  <Badge key={`${c}-${j}`} variant="secondary">{c}</Badge>
                ))}
              </div>
            ) : null}
            {a.effect ? <p className="mt-1 text-content-secondary">{a.effect}</p> : null}
          </div>
        ))}

        {card.effect ? <p className="text-sm text-content-secondary">{card.effect}</p> : null}
        <div className="flex flex-wrap gap-2">
          {card.trainerType ? <Badge variant="secondary">{card.trainerType}</Badge> : null}
          {card.energyType ? <Badge variant="secondary">{card.energyType}</Badge> : null}
        </div>

        {card.weaknesses?.length || card.resistances?.length || card.retreat !== null ? (
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-content-secondary">
            {card.weaknesses?.map((w, i) => (
              <span key={`weakness-${i}`}>Weakness {w.type} {w.value}</span>
            ))}
            {card.resistances?.map((r, i) => (
              <span key={`resistance-${i}`}>Resistance {r.type} {r.value}</span>
            ))}
            {card.retreat !== null ? <span>Retreat {card.retreat}</span> : null}
          </div>
        ) : null}

        <Subtle className="pt-1">
          {card.setName}
          {card.localId ? ` · ${card.localId}` : ""}
          {card.rarity ? ` · ${card.rarity}` : ""}
          {card.regulationMark ? ` · ${card.regulationMark}` : ""}
        </Subtle>
      </div>
    </article>
  );
}
