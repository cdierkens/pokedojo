import type { DecklistEntry } from "@pokedojo/logic";

import { Badge, Button, Input, Panel } from "@pokedojo/ui";
import { Form } from "react-router";

import { SAMPLE_DECK } from "~/features/toolbelt/sample-deck";

import { type CardLegality, CardRow, type DeckCheckSummary, DeckCheckSummaryBar } from "./DeckCheckResults";

const EXAMPLE_SUMMARY: DeckCheckSummary = {
  deckSizeValid: true,
  rotated: 0,
  standardLegal: 60,
  total: 60,
  unknown: 0,
};

const EXAMPLE_ROWS: readonly { readonly card: CardLegality; readonly entry: DecklistEntry }[] = [
  {
    card: {
      collectorNumber: "128",
      count: 4,
      isExpandedLegal: true,
      isStandardLegal: true,
      name: "Dreepy",
      regulationMark: "H",
      setCode: "TWM",
    },
    entry: { count: 4, name: "Dreepy", ref: { collectorNumber: "128", setCode: "TWM" } },
  },
  {
    card: {
      collectorNumber: "114",
      count: 4,
      isExpandedLegal: true,
      isStandardLegal: true,
      name: "Boss's Orders",
      regulationMark: "I",
      setCode: "MEG",
    },
    entry: { count: 4, name: "Boss's Orders", ref: { collectorNumber: "114", setCode: "MEG" } },
  },
  {
    card: {
      collectorNumber: "5",
      count: 4,
      isExpandedLegal: true,
      isStandardLegal: true,
      name: "Basic Psychic Energy",
      setCode: "SVE",
    },
    entry: { count: 4, name: "Basic Psychic Energy", ref: { collectorNumber: "5", setCode: "SVE" } },
  },
];

export function DeckCheckExample({ isSubmitting }: { isSubmitting: boolean }) {
  return (
    <section aria-labelledby="deck-check-example-heading">
      <Panel className="border-dashed bg-surface-sunken/30">
        <div className="flex flex-wrap items-center gap-2">
          <h2
            className="text-sm font-semibold uppercase tracking-wide text-content-subtle"
            id="deck-check-example-heading"
          >
            Example result
          </h2>
          <Badge variant="outline">Example</Badge>
        </div>
        <p className="mt-1 text-sm text-content-subtle">Sample data, not a live result.</p>

        <div className="mt-4">
          <DeckCheckSummaryBar summary={EXAMPLE_SUMMARY} />
          <div className="space-y-1">
            {EXAMPLE_ROWS.map(({ card, entry }) => (
              <CardRow card={card} entry={entry} key={`${entry.ref.setCode}-${entry.ref.collectorNumber}`} />
            ))}
          </div>
        </div>

        <Form className="mt-4" method="post">
          <Input name="decklist" type="hidden" value={SAMPLE_DECK.body} />
          <Button className="w-full justify-center" isLoading={isSubmitting} type="submit">
            Check this sample deck
          </Button>
        </Form>
      </Panel>
    </section>
  );
}
