import type { CoachingNote, DeckIdentityResult, OrphanWarning, RadarScore } from "@pokedojo/logic";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";

import {
  ArchetypeProfileQueries,
  ArchetypeProfileQueriesLayer,
  CardFunctionQueries,
  CardFunctionQueriesLayer,
  CardSearch,
  CardSearchLive,
} from "@pokedojo/db";
import {
  buildCardIdMap,
  computeOverlay,
  deriveRoleMap,
  detectOrphans,
  generateCoaching,
  matchArchetype,
  parseDecklist,
  rekeyRoleMap,
  scoreDeck,
} from "@pokedojo/logic";
import { Button, Callout, Field, RadarChart, Textarea } from "@pokedojo/ui";
import { Effect } from "effect";
import { ClipboardPaste } from "lucide-react";
import { Form, Link, useActionData, useNavigation } from "react-router";

import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { requireFlag } from "~/lib/feature-flags.server";
import { buildMeta, SITE_URL } from "~/lib/meta";
import { runAction } from "~/lib/run-effect";

export function ErrorBoundary() {
  return <RouteErrorBoundary backTo={{ href: "/toolbelt", label: "Back to Toolbelt" }} />;
}

export async function loader({ request }: LoaderFunctionArgs) {
  await requireFlag("deck-radar", request);
  return null;
}

export function meta() {
  return buildMeta({
    description: "Paste your decklist and get a 7-axis strategic identity radar — draw power, consistency, disruption, and more.",
    title: "Deck Identity Radar",
    url: `${SITE_URL}/toolbelt/deck-audit`,
  });
}

export const action = async ({ request }: ActionFunctionArgs) => {
  const formData = await request.formData();
  const decklistText = formData.get("decklist")?.toString() || "";

  if (!decklistText.trim()) {
    return { error: "Please paste a decklist." };
  }

  const parsed = parseDecklist(decklistText);

  if (parsed.sections.length === 0) {
    return { error: "Could not parse any sections. Make sure you're using TCG Live export format." };
  }

  const program = Effect.gen(function* () {
    // 1. Build audit-id map from parsed decklist (audit ids are Live refs, not doc ids)
    const { cardCounts, cardNames, cardRefs } = buildCardIdMap(parsed.sections);
    const energyIds = [...cardCounts.keys()].filter((id) => !cardRefs.has(id));

    // 2. Resolve Live refs to canonical tcgdex doc ids — card_functions is keyed by doc id
    const cardSearch = yield* CardSearch;
    const resolvedPairs = yield* Effect.all(
      [...cardRefs].map(([auditId, ref]) =>
        cardSearch.getByRef(ref).pipe(Effect.map((card) => [auditId, card?.docId ?? null] as const)),
      ),
      { concurrency: 10 },
    );
    const auditIdToDocId = new Map<string, null | string>(resolvedPairs);
    const docIds = resolvedPairs.flatMap(([, docId]) => (docId === null ? [] : [docId]));

    // 3. Derive axis roles from card_functions by doc id, then re-key onto audit ids
    const functionQueries = yield* CardFunctionQueries;
    const classifiedByDocId = deriveRoleMap(yield* functionQueries.getForCards(docIds));
    const { classified, unclassified } = rekeyRoleMap(classifiedByDocId, auditIdToDocId, energyIds);

    // 4. Score the deck on 7 axes
    const radar = scoreDeck(parsed, classified);

    // 5. Generate coaching from axis shape
    const coaching = generateCoaching(radar);

    // 6. Check for archetype match → orphans + overlay
    const profileQueries = yield* ArchetypeProfileQueries;
    const docs = yield* profileQueries.listAll();
    const profiles = docs.map((doc) => ({
      ...doc,
      coreCards: [...doc.coreCards],
      variableCards: [...doc.variableCards],
    }));

    const match = matchArchetype(parsed, profiles);

    let archetypeOverlay: DeckIdentityResult["archetypeOverlay"];
    let orphans: readonly OrphanWarning[] = [];

    if (match) {
      orphans = detectOrphans(parsed, match.profile);

      const overlayCoreCards = match.profile.coreCards.map((c) => ({
        avgCopies: c.avgCopies,
        category: c.category,
        name: c.name,
        weightedInclusion: c.weightedInclusion,
      }));
      const overlayRadar = computeOverlay(overlayCoreCards, classified);

      const CORE_OVERLAP_EXACT_THRESHOLD = 1;
      const confidence = match.matchScore >= CORE_OVERLAP_EXACT_THRESHOLD ? "exact" as const : "partial" as const;

      archetypeOverlay = {
        archetype: match.profile.variantName,
        confidence,
        radar: overlayRadar,
      };
    }

    // Map unclassified IDs back to display names for UI
    const unclassifiedNames = unclassified.map((id) => cardNames.get(id) ?? id);

    const result: DeckIdentityResult = {
      archetypeOverlay,
      coaching,
      orphans,
      radar,
      unclassifiedCards: unclassifiedNames,
    };

    return result;
  });

  const actionResult = await runAction(
    program.pipe(
      Effect.map((result) => ({ _tag: "success" as const, result })),
      Effect.catchTag("AmbiguousLiveCodeError", () =>
        Effect.succeed({
          _tag: "conflict" as const,
          error: "Set data conflict — a TCG Live set code maps to more than one set.",
        }),
      ),
      Effect.provide(CardFunctionQueriesLayer),
      Effect.provide(CardSearchLive),
      Effect.provide(ArchetypeProfileQueriesLayer),
    ),
    { spanName: "action.deck-identity-radar" },
  );

  if (actionResult._tag === "conflict") {
    return { error: actionResult.error };
  }

  return { result: actionResult.result };
};

type ActionData = ReturnType<typeof action> extends Promise<infer T> ? T : never;

export default function DeckAuditRoute() {
  const actionData = useActionData<ActionData>();
  const navigation = useNavigation();
  const isSubmitting = navigation.state === "submitting";

  const error = actionData && "error" in actionData ? actionData.error : null;
  const result = actionData && "result" in actionData ? actionData.result : null;

  return (
    <div className="container mx-auto px-6 py-12 max-w-4xl">
      <div className="mb-8">
        <Link className="text-sm text-content-subtle hover:text-brand transition-colors" to="/toolbelt">
          ← Toolbelt
        </Link>
        <h1 className="text-3xl font-bold tracking-tight mt-2">
          <ClipboardPaste className="inline-block mr-2 h-7 w-7 text-brand" />
          Deck Identity Radar
        </h1>
        <p className="mt-2 text-content-subtle">
          Paste your TCG Live deck export to see your deck&apos;s strategic identity on 7 axes.
        </p>
      </div>

      <div className="grid gap-8 lg:grid-cols-2">
        {/* Input panel */}
        <div>
          <Form method="post">
            <Field htmlFor="decklist" label="Deck Export">
              <Textarea
                className="h-64 resize-none font-mono"
                data-testid="deck-audit-input"
                id="decklist"
                name="decklist"
                placeholder={`Pokémon: 12\n2 Dragapult ex SFA 130\n4 Drakloak SFA 129\n...\n\nTrainer: 38\n4 Ultra Ball ASC 264\n...\n\nEnergy: 10\n4 Psychic Energy SVE 5\n...\n\nTotal Cards: 60`}
              />
            </Field>
            <Button
              className="mt-4 w-full justify-center"
              data-testid="deck-audit-submit"
              isLoading={isSubmitting}
              type="submit"
            >
              {isSubmitting ? "Analyzing…" : "Analyze Deck"}
            </Button>
          </Form>
        </div>

        {/* Results panel */}
        <div>
          {error && (
            <Callout title="Analysis failed" variant="critical">
              {error}
            </Callout>
          )}

          {result && <RadarResults result={result} />}

          {!result && !error && (
            <div className="rounded-lg border border-border/30 bg-surface-sunken/30 p-8 text-center text-content-subtle text-sm">
              <ClipboardPaste className="h-10 w-10 mx-auto mb-3 opacity-30" />
              <p>Paste a deck export and hit analyze to see your deck&apos;s strategic identity.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function RadarResults({ result }: { result: DeckIdentityResult }) {
  return (
    <div className="space-y-6" data-testid="radar-results">
      {/* Archetype match header */}
      {result.archetypeOverlay && (
        <div className="rounded-lg border border-brand/30 bg-brand/5 p-4">
          <h3 className="font-semibold text-brand">
            Matched: {result.archetypeOverlay.archetype}
          </h3>
          <p className="text-xs text-content-subtle mt-1">
            Confidence: {result.archetypeOverlay.confidence}
          </p>
        </div>
      )}

      {/* Radar chart */}
      <div className="rounded-lg border border-border/30 bg-surface-sunken/30 p-4">
        <h4 className="text-sm font-semibold text-content-subtle uppercase tracking-wide mb-3">
          Strategic Identity
        </h4>
        <RadarChart
          axes={result.radar.map((s: RadarScore) => ({
            axis: s.axis,
            label: s.label,
            score: s.score,
          }))}
          className="w-full max-w-[300px] mx-auto text-content"
          overlay={result.archetypeOverlay?.radar.map((s: RadarScore) => ({
            axis: s.axis,
            label: s.label,
            score: s.score,
          }))}
        />
      </div>

      {/* Unclassified cards warning */}
      {result.unclassifiedCards.length > 0 && (
        <div className="rounded-lg border border-status-caution/30 bg-status-caution/10 p-3 text-xs text-status-caution">
          <span className="font-medium">{result.unclassifiedCards.length} card(s)</span> not yet classified — their contributions aren&apos;t reflected in scores.
        </div>
      )}

      {/* Coaching notes */}
      {result.coaching.length > 0 && (
        <div>
          <h4 className="text-sm font-semibold text-content-subtle uppercase tracking-wide mb-2">
            Coaching
          </h4>
          <div className="space-y-2">
            {result.coaching.map((note: CoachingNote, i: number) => (
              <div className="rounded-lg border border-border/30 bg-surface-sunken/30 p-3" key={`${note.type}-${String(i)}`}>
                <p className="text-sm">{note.text}</p>
                <p className="text-xs text-content-subtle mt-1 capitalize">
                  {note.relatedAxes.map((a) => a.replace(/-/g, " ")).join(", ")} · {note.type}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Orphan warnings */}
      {result.orphans.length > 0 && (
        <div>
          <h4 className="text-sm font-semibold text-content-subtle uppercase tracking-wide mb-2">
            Orphaned Cards
          </h4>
          <div className="space-y-2">
            {result.orphans.map((orphan: OrphanWarning) => (
              <div className="rounded-lg border border-status-caution/30 bg-status-caution/10 p-3" key={orphan.card}>
                <span className="text-sm font-medium">{orphan.card}</span>
                <p className="text-xs text-content-subtle mt-1">{orphan.issue}</p>
                {orphan.suggestion && (
                  <p className="text-xs text-status-caution/80 mt-1">💡 {orphan.suggestion}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
