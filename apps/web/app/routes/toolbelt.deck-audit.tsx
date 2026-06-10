import type { CoachingNote, DeckIdentityResult, OrphanWarning, RadarScore } from "@pokedojo/logic/src/deck-audit";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";

import { ArchetypeProfileQueries, ArchetypeProfileQueriesLayer, CardClassifier, CardClassifierLive } from "@pokedojo/db";
import { buildCardIdMap, computeOverlay, detectOrphans, generateCoaching, matchArchetype, scoreDeck } from "@pokedojo/logic/src/deck-audit";
import { parseDecklist } from "@pokedojo/logic/src/decklist/parser";
import { RadarChart } from "@pokedojo/ui";
import { Effect } from "effect";
import { ClipboardPaste, Loader2 } from "lucide-react";
import { Form, Link, useActionData, useNavigation } from "react-router";

import { requireFlag } from "~/lib/feature-flags.server";
import { buildMeta, SITE_URL } from "~/lib/meta";
import { runAction } from "~/lib/run-effect";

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
    // 1. Build card ID map from parsed decklist
    const { cardCounts, cardNames } = buildCardIdMap(parsed.sections);
    const cardIds = [...cardCounts.keys()];

    // 2. Get cached role classifications (keyed by card ID)
    const classifier = yield* CardClassifier;
    const { classified, unclassified } = yield* classifier.getCachedClassifications(cardIds);

    // 3. Score the deck on 7 axes
    const radar = scoreDeck(parsed, classified);

    // 4. Generate coaching from axis shape
    const coaching = generateCoaching(radar);

    // 5. Check for archetype match → orphans + overlay
    const profileQueries = yield* ArchetypeProfileQueries;
    const docs = yield* profileQueries.listAll();
    const profiles = docs.map((doc) => ({
      ...doc,
      clusters: doc.clusters.map((c) => ({ ...c, cards: [...c.cards] })),
      coreCards: [...doc.coreCards],
      variableCards: [...doc.variableCards],
    }));

    const match = matchArchetype(parsed, profiles);

    let archetypeOverlay: DeckIdentityResult["archetypeOverlay"];
    let orphans: readonly OrphanWarning[] = [];

    if (match) {
      // Build card count map for orphan detection (still name-based for cluster matching)
      const deckCards = new Map<string, number>();
      for (const section of parsed.sections) {
        for (const entry of section.entries) {
          deckCards.set(entry.name, (deckCards.get(entry.name) ?? 0) + entry.count);
        }
      }

      orphans = detectOrphans(deckCards, match.profile.clusters);

      // Compute overlay from core cards
      const overlayCoreCards = match.profile.coreCards.map((c) => ({
        avgCopies: c.avgCopies,
        category: c.category,
        name: c.name,
        weightedInclusion: c.weightedInclusion,
      }));
      const overlayRadar = computeOverlay(overlayCoreCards, classified);

      archetypeOverlay = {
        archetype: match.archetype,
        confidence: match.confidence,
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

  const result = await runAction(
    program.pipe(
      Effect.provide(CardClassifierLive),
      Effect.provide(ArchetypeProfileQueriesLayer),
    ),
    { spanName: "action.deck-identity-radar" },
  );

  return { result };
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
            <label className="block text-sm font-medium mb-2" htmlFor="decklist">
              Deck Export
            </label>
            <textarea
              className="w-full h-64 rounded-lg border border-border bg-surface-sunken p-4 font-mono text-sm placeholder:text-content-subtle/50 focus:border-brand focus:ring-1 focus:ring-brand outline-none resize-none"
              data-testid="deck-audit-input"
              id="decklist"
              name="decklist"
              placeholder={`Pokémon: 12\n2 Dragapult ex SFA 130\n4 Drakloak SFA 129\n...\n\nTrainer: 38\n4 Ultra Ball ASC 264\n...\n\nEnergy: 10\n4 Psychic Energy SVE 5\n...\n\nTotal Cards: 60`}
            />
            <button
              className="mt-4 w-full rounded-lg bg-brand px-4 py-2.5 font-medium text-white hover:bg-brand/90 disabled:opacity-50 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-2"
              data-testid="deck-audit-submit"
              disabled={isSubmitting}
              type="submit"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Analyzing...
                </>
              ) : (
                "Analyze Deck"
              )}
            </button>
          </Form>
        </div>

        {/* Results panel */}
        <div>
          {error && (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">
              {error}
            </div>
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
        <div className="rounded-lg border border-yellow-500/30 bg-yellow-500/10 p-3 text-xs text-yellow-300">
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
              <div className="rounded-lg border border-yellow-500/30 bg-yellow-500/10 p-3" key={orphan.card}>
                <span className="text-sm font-medium">{orphan.card}</span>
                <p className="text-xs text-content-subtle mt-1">{orphan.issue}</p>
                {orphan.suggestion && (
                  <p className="text-xs text-yellow-300/80 mt-1">💡 {orphan.suggestion}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
