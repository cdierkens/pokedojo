import type { DecklistEntry, DecklistSection } from "@pokedojo/logic";
import type { ActionFunctionArgs } from "react-router";

import { CardRepositoryLive } from "@pokedojo/db";
import { type AmbiguousLiveCodeError, CardRepository, parseDecklist, type RepositoryError } from "@pokedojo/logic";
import { Button, Callout, Field, Textarea } from "@pokedojo/ui";
import { Effect } from "effect";
import { AlertCircle, CheckCircle2, ClipboardPaste, ExternalLink, XCircle } from "lucide-react";
import { Form, Link, useActionData, useNavigation } from "react-router";

import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { buildMeta, SITE_URL } from "~/lib/meta";
import { runAction } from "~/lib/run-effect";

interface CardLegality {
  collectorNumber: string;
  count: number;
  error?: string;
  isExpandedLegal: boolean | null;
  isStandardLegal: boolean | null;
  name: string;
  regulationMark?: string;
  setCode: string;
}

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

// Basic energy card names — always legal regardless of set/print
const BASIC_ENERGY_NAMES = new Set([
  "basic darkness energy",
  "basic fighting energy",
  "basic fire energy",
  "basic grass energy",
  "basic lightning energy",
  "basic metal energy",
  "basic psychic energy",
  "basic water energy",
  "basic {d} energy",
  "basic {f} energy",
  "basic {g} energy",
  "basic {l} energy",
  "basic {m} energy",
  "basic {p} energy",
  "basic {r} energy",
  "basic {w} energy",
  "darkness energy",
  "fighting energy",
  "fire energy",
  "grass energy",
  "lightning energy",
  "metal energy",
  "psychic energy",
  "water energy",
]);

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
  if (BASIC_ENERGY_NAMES.has(cardName.toLowerCase())) {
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
  const formData = await request.formData();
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
              {/* Summary bar */}
              <div className="rounded-lg border border-border/50 bg-surface-raised p-4 mb-6">
                <div className="flex items-center gap-4 text-sm flex-wrap">
                  <div className="flex items-center gap-1.5">
                    <span className="text-content-subtle">{result.summary.total} cards</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4 text-status-positive" />
                    <span>{result.summary.standardLegal} legal</span>
                  </div>
                  {result.summary.rotated > 0 && (
                    <div className="flex items-center gap-1.5">
                      <XCircle className="h-4 w-4 text-status-critical" />
                      <span>{result.summary.rotated} rotated</span>
                    </div>
                  )}
                  {result.summary.unknown > 0 && (
                    <div className="flex items-center gap-1.5">
                      <AlertCircle className="h-4 w-4 text-status-caution" />
                      <span>{result.summary.unknown} unknown</span>
                    </div>
                  )}
                </div>
                {!result.summary.deckSizeValid && (
                  <p className="mt-2 text-sm text-status-critical font-medium">
                    ✗ Deck has {result.summary.total} cards — Standard requires exactly 60.
                  </p>
                )}
                {result.summary.deckSizeValid && result.summary.rotated === 0 && result.summary.unknown === 0 && (
                  <p className="mt-2 text-sm text-status-positive font-medium">
                    ✓ This deck is Standard-legal!
                  </p>
                )}
                {result.summary.rotated > 0 && (
                  <p className="mt-2 text-sm text-status-critical">
                    {result.summary.rotated} card(s) have rotated out of Standard.
                  </p>
                )}
              </div>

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

          {!result && !error && (
            <div className="rounded-lg border border-border/30 bg-surface-sunken/30 p-8 text-center text-content-subtle text-sm">
              <ClipboardPaste className="h-10 w-10 mx-auto mb-3 opacity-30" />
              <p>Paste a deck export and hit check to see results here.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function CardRow({ card, entry }: { card?: CardLegality; entry: DecklistEntry; }) {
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

function SectionResults({ cards, section }: { cards: CardLegality[]; section: DecklistSection; }) {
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
