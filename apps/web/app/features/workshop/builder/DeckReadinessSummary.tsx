import type { Decklist } from "@pokedojo/types";

import { deckReadiness } from "@pokedojo/logic";
import { Badge, Callout, Panel } from "@pokedojo/ui";
import { Link } from "react-router";

export function DeckReadinessSummary({ decklist }: { readonly decklist: Decklist }) {
  const readiness = deckReadiness(decklist);
  return (
    <Panel className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-lg font-semibold text-content-primary">{readiness.total}/60 cards</span>
        <Badge variant={readiness.isReady ? "positive" : "secondary"}>
          {readiness.isReady ? "Ready" : "Needs work"}
        </Badge>
      </div>
      <p className="text-sm text-content-subtle">
        Pokémon {readiness.sectionCounts.Pokémon} · Trainer {readiness.sectionCounts.Trainer} · Energy{" "}
        {readiness.sectionCounts.Energy}
      </p>
      {readiness.copyViolations.length > 0 ? (
        <Callout title="Copy limit exceeded" variant="caution">
          <ul className="list-disc space-y-1 pl-5">
            {readiness.copyViolations.map((violation) => (
              <li key={violation.name}>
                {violation.name}: {violation.count} copies (max {violation.limit})
              </li>
            ))}
          </ul>
        </Callout>
      ) : null}
      <p className="text-sm text-content-subtle">
        {readiness.legality.message}{" "}
        <Link className="font-medium text-brand hover:underline" to={readiness.legality.href}>
          Open Deck Check
        </Link>
      </p>
    </Panel>
  );
}
