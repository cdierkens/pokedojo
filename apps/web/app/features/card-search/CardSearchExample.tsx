import { Badge, ButtonLink, Panel } from "@pokedojo/ui";

import { CardSearchResultItem } from "./CardSearchResultItem";
import { CARD_SEARCH_EXAMPLE_HREF, CARD_SEARCH_EXAMPLE_RESULT } from "./example-result";

export function CardSearchExample() {
  return (
    <section aria-labelledby="card-search-example-heading" className="mt-8">
      <Panel className="border-dashed bg-surface-sunken/30">
        <div className="flex flex-wrap items-center gap-2">
          <h2
            className="text-sm font-semibold uppercase tracking-wide text-content-subtle"
            id="card-search-example-heading"
          >
            Example result
          </h2>
          <Badge variant="outline">Example</Badge>
        </div>
        <p className="mt-1 text-sm text-content-subtle">Sample data, not a live result.</p>

        <ul className="mt-4 space-y-3">
          <CardSearchResultItem result={CARD_SEARCH_EXAMPLE_RESULT} />
        </ul>

        <div className="mt-4">
          <ButtonLink href={CARD_SEARCH_EXAMPLE_HREF} size="sm" variant="outline">
            See gust cards in Standard
          </ButtonLink>
        </div>
      </Panel>
    </section>
  );
}
