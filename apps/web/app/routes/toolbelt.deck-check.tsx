import type { ActionFunctionArgs } from "react-router";

import { CardRepositoryLive } from "@pokedojo/db";
import {
  type AmbiguousLiveCodeError,
  CardRepository,
  isBasicEnergyName,
  parseDecklist,
  type RepositoryError,
} from "@pokedojo/logic";
import { Button, Callout, Field, Textarea } from "@pokedojo/ui";
import { Effect } from "effect";
import { ClipboardPaste, ExternalLink } from "lucide-react";
import { Form, Link, useActionData, useNavigation } from "react-router";

import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { DeckCheckExample } from "~/features/deck-check/DeckCheckExample";
import { type CardLegality, DeckCheckSummaryBar, SectionResults } from "~/features/deck-check/DeckCheckResults";
import { buildMeta, SITE_URL } from "~/lib/meta";
import { requireFormData } from "~/lib/request-body";
import { runAction } from "~/lib/run-effect";

export function ErrorBoundary() {
  return <RouteErrorBoundary backTo={{ href: "/toolbelt", label: "Back to Toolbelt" }} />;
}

export function meta() {
  return buildMeta({
    description: "Paste your TCG Live deck export to check Standard and Expanded legality for every card.",
    title: "Deck Legality Check",
    url: `${SITE_URL}/toolbelt/deck-check`,
  });
}

function resolveCardLegality(
  setCode: string,
  collectorNumber: string,
  cardName: string,
): Effect.Effect<
  null | { expanded: boolean; regulationMark?: string; standard: boolean },
  AmbiguousLiveCodeError | RepositoryError,
  CardRepository
> {
  // Basic energies are always legal in every format
  if (isBasicEnergyName(cardName)) {
    return Effect.succeed({ expanded: true, standard: true });
  }

  return Effect.gen(function* () {
    const repo = yield* CardRepository;
    const card = yield* repo.getCard({ collectorNumber, setCode }).pipe(
      Effect.catchTag("CardNotFoundError", () => Effect.succeed(null)),
    );

    if (card === null) {
      return null;
    }

    return {
      expanded: card.legality.expanded,
      regulationMark: card.regulationMark,
      standard: card.legality.standard,
    };
  });
}

export const action = async ({ request }: ActionFunctionArgs) => {
  const formData = await requireFormData(request);
  const decklistText = formData.get("decklist")?.toString() || "";

  if (!decklistText.trim()) {
    return { error: "Please paste a decklist." };
  }

  const parsed = parseDecklist(decklistText);

  const firstError = parsed.errors[0];
  if (firstError !== undefined) {
    return { error: `Line ${firstError.line}: ${firstError.message} (${firstError.rawLine})` };
  }

  if (parsed.sections.length === 0) {
    return { error: "Could not parse any sections. Make sure you're using TCG Live export format." };
  }

  // Collect unique card refs and resolve legality
  const allEntries = parsed.sections.flatMap((s) => s.entries);

  const program = Effect.gen(function* () {
    const cardResults: CardLegality[] = [];

    // Batch-resolve legality (limit concurrency to avoid Firestore contention)
    const batchSize = 10;
    for (let i = 0; i < allEntries.length; i += batchSize) {
      const batch = allEntries.slice(i, i + batchSize);
      const results = yield* Effect.all(
        batch.map((entry) =>
          resolveCardLegality(entry.ref.setCode, entry.ref.collectorNumber, entry.name).pipe(
            Effect.map((legality) => ({
              collectorNumber: entry.ref.collectorNumber,
              count: entry.count,
              error: legality === null ? "Could not resolve" : undefined,
              isExpandedLegal: legality?.expanded ?? null,
              isStandardLegal: legality?.standard ?? null,
              name: entry.name,
              regulationMark: legality?.regulationMark,
              setCode: entry.ref.setCode,
            })),
          ),
        ),
        { concurrency: "unbounded" },
      );
      cardResults.push(...results);
    }

    return cardResults;
  });

  const actionResult = await runAction(
    program.pipe(
      Effect.map((cards) => ({ _tag: "success" as const, cards })),
      Effect.catchTag("AmbiguousLiveCodeError", () =>
        Effect.succeed({
          _tag: "conflict" as const,
          error: "Set data conflict — a TCG Live set code maps to more than one set.",
        }),
      ),
      Effect.provide(CardRepositoryLive),
    ),
    { spanName: "action.deck-check" },
  );

  if (actionResult._tag === "conflict") {
    return { error: actionResult.error };
  }

  const cardResults = actionResult.cards;

  const standardLegal = cardResults.filter((c) => c.isStandardLegal === true).reduce((sum, c) => sum + c.count, 0);
  const rotated = cardResults.filter((c) => c.isStandardLegal === false).reduce((sum, c) => sum + c.count, 0);
  const unknown = cardResults.filter((c) => c.isStandardLegal === null).reduce((sum, c) => sum + c.count, 0);
  const totalCards = cardResults.reduce((sum, c) => sum + c.count, 0);
  const deckSizeValid = totalCards === 60;

  return {
    cards: cardResults,
    parsed,
    summary: {
      deckSizeValid,
      rotated,
      standardLegal,
      total: totalCards,
      unknown,
    },
  };
};

export default function DeckCheck() {
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const isSubmitting = navigation.state === "submitting";

  const result = actionData && "cards" in actionData ? actionData : null;
  const error = actionData && "error" in actionData ? actionData.error : null;

  return (
    <div className="container mx-auto px-6 py-12 max-w-4xl">
      <div className="mb-8">
        <Link className="text-sm text-content-subtle hover:text-brand transition-colors" to="/toolbelt">
          ← Toolbelt
        </Link>
        <h1 className="text-3xl font-bold tracking-tight mt-2">
          <ClipboardPaste className="inline-block mr-2 h-7 w-7 text-brand" />
          Deck Legality Check
        </h1>
        <p className="mt-2 text-content-subtle">
          Paste your TCG Live deck export to check Standard legality for every card.
        </p>
      </div>

      <div className="grid gap-8 lg:grid-cols-2">
        {/* Input panel */}
        <div>
          <Form method="post">
            <Field htmlFor="decklist" label="Deck Export">
              <Textarea
                className="h-64 resize-none font-mono"
                id="decklist"
                name="decklist"
                placeholder={`Pokémon: 12
2 Latias ex SSP 76
1 Chien-Pao SSP 56
...

Trainer: 13
4 Ultra Ball ASC 264
...

Energy: 9
5 Basic {G} Energy MEE 1
...

Total Cards: 60`}
              />
            </Field>
            <Button
              className="mt-4 w-full justify-center"
              isLoading={isSubmitting}
              type="submit"
            >
              {isSubmitting ? "Checking…" : "Check Legality"}
            </Button>
          </Form>

          <div className="mt-4 text-xs text-content-subtle">
            <p>
              Don't have your export handy?{" "}
              <a
                className="text-brand hover:underline inline-flex items-center gap-1"
                href="https://limitlesstcg.com/cards"
                rel="noopener noreferrer"
                target="_blank"
              >
                Search on Limitless TCG <ExternalLink className="h-3 w-3" />
              </a>
            </p>
          </div>
        </div>

        {/* Results panel */}
        <div>
          {error && (
            <Callout title="Unable to check deck" variant="critical">
              {error}
            </Callout>
          )}

          {result?.summary && (
            <div>
              <DeckCheckSummaryBar summary={result.summary} />

              {/* Per-section results */}
              {result.parsed?.sections.map((section, i) => (
                <SectionResults
                  cards={result.cards ?? []}
                  key={i}
                  section={section}
                />
              ))}
            </div>
          )}

          {!result && !error && <DeckCheckExample isSubmitting={isSubmitting} />}
        </div>
      </div>
    </div>
  );
}
