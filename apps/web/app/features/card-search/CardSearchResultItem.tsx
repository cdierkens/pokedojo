import type { CardFunctionResult } from "@pokedojo/logic";

import { Badge, CardFace } from "@pokedojo/ui";

const SOURCE_LABEL: Record<string, string> = {
  ability: "Ability",
  attack: "Attack",
  energy: "Energy",
  item: "Item",
  pokemon: "Pokémon",
  stadium: "Stadium",
  supporter: "Supporter",
  tool: "Tool",
};

export function CardSearchResultItem({ result }: { result: CardFunctionResult }) {
  const primary = result.matchedEntries.find((e) => e.primary) ?? result.matchedEntries[0];
  const secondary = result.matchedEntries.filter((e) => e !== primary);

  return (
    <li className="rounded-xl border border-border/50 bg-surface-raised p-5">
      <CardFace card={result.card} zoomOnHover />

      <div className="mt-3 flex flex-col items-end gap-1.5">
        <div className="flex flex-wrap justify-end gap-2">
          {primary ? (
            <Badge variant="brand">
              ★ {primary.function}
              {primary.target ? ` → ${primary.target}` : ""}
              <span className="opacity-70">({SOURCE_LABEL[primary.source] ?? primary.source})</span>
            </Badge>
          ) : null}
          {secondary.map((entry, index) => (
            <Badge key={`${entry.function}-${index}`} variant="secondary">
              {entry.function}
              {entry.target ? ` → ${entry.target}` : ""}
            </Badge>
          ))}
        </div>

        {result.playRate > 0 ? (
          <p className="text-sm text-content-subtle">
            in ~{Math.round(result.playRate * 100)}% of decks
          </p>
        ) : null}

        {result.matchedArchetypes.length > 0 ? (
          <p className="text-sm text-content-subtle">
            in {result.matchedArchetypes.map((a) => `${a.archetype} ${Math.round(a.inclusion * 100)}%`).join(", ")}
          </p>
        ) : null}
      </div>
    </li>
  );
}
