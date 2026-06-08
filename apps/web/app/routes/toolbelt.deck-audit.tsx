import type { BasilAuditResult, BasilCategory, ClusterAuditItem, CoreMissingItem, DeckAudit, UnusualCardItem } from "@pokedojo/logic/src/deck-audit";
import type { ActionFunctionArgs } from "react-router";

import { ArchetypeProfileQueries, ArchetypeProfileQueriesLayer } from "@pokedojo/db";
import { auditDeck, basilAudit, matchArchetype } from "@pokedojo/logic/src/deck-audit";
import { parseDecklist } from "@pokedojo/logic/src/decklist/parser";
import { Effect } from "effect";
import { AlertTriangle, CheckCircle2, ClipboardPaste, Loader2, XCircle } from "lucide-react";
import { Form, Link, useActionData, useNavigation } from "react-router";

import { buildMeta, SITE_URL } from "~/lib/meta";
import { runAction } from "~/lib/run-effect";

export function meta() {
  return buildMeta({
    description: "Paste your decklist and get archetype-aware health analysis — missing core cards, incomplete combos, and tech suggestions.",
    title: "Deck Health Audit",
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
    const queries = yield* ArchetypeProfileQueries;
    const docs = yield* queries.listAll();
    // Map to mutable arrays expected by logic layer
    return docs.map((doc) => ({
      ...doc,
      clusters: doc.clusters.map((c) => ({ ...c, cards: [...c.cards] })),
      coreCards: [...doc.coreCards],
      variableCards: [...doc.variableCards],
    }));
  });

  const profiles = await runAction(
    program.pipe(Effect.provide(ArchetypeProfileQueriesLayer)),
    { spanName: "action.deck-audit" },
  );

  const match = matchArchetype(parsed, profiles);

  if (match) {
    const audit = auditDeck(parsed, match.profile);
    return { audit, match: { archetype: match.archetype, confidence: match.confidence }, type: "archetype" };
  }

  // Fallback to generic Basil role audit
  const basil = basilAudit(parsed);
  return { basil, type: "basil" };
};

type ActionData = ReturnType<typeof action> extends Promise<infer T> ? T : never;

export default function DeckAuditRoute() {
  const actionData = useActionData<ActionData>();
  const navigation = useNavigation();
  const isSubmitting = navigation.state === "submitting";

  const error = actionData && "error" in actionData ? actionData.error : null;

  // Narrow the discriminated union
  let auditData: null | { audit: DeckAudit; match: { archetype: string; confidence: string } } = null;
  let basilData: null | { basil: BasilAuditResult } = null;

  if (actionData && "type" in actionData) {
    if (actionData.type === "archetype" && "audit" in actionData && "match" in actionData && actionData.audit && actionData.match) {
      auditData = { audit: actionData.audit, match: actionData.match };
    } else if (actionData.type === "basil" && "basil" in actionData && actionData.basil) {
      basilData = { basil: actionData.basil };
    }
  }

  return (
    <div className="container mx-auto px-6 py-12 max-w-4xl">
      <div className="mb-8">
        <Link className="text-sm text-content-subtle hover:text-brand transition-colors" to="/toolbelt">
          ← Toolbelt
        </Link>
        <h1 className="text-3xl font-bold tracking-tight mt-2">
          <ClipboardPaste className="inline-block mr-2 h-7 w-7 text-brand" />
          Deck Health Audit
        </h1>
        <p className="mt-2 text-content-subtle">
          Paste your TCG Live deck export to get archetype-aware health analysis.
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
                "Audit Deck"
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

          {auditData && <ArchetypeAuditResults audit={auditData.audit} match={auditData.match} />}
          {basilData && <BasilAuditResults basil={basilData.basil} />}

          {!auditData && !basilData && !error && (
            <div className="rounded-lg border border-border/30 bg-surface-sunken/30 p-8 text-center text-content-subtle text-sm">
              <ClipboardPaste className="h-10 w-10 mx-auto mb-3 opacity-30" />
              <p>Paste a deck export and hit audit to see health analysis.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function ArchetypeAuditResults({ audit, match }: { audit: DeckAudit; match: { archetype: string; confidence: string } }) {
  return (
    <div className="space-y-6" data-testid="audit-results">
      {/* Header */}
      <div className="rounded-lg border border-brand/30 bg-brand/5 p-4">
        <h3 className="font-semibold text-brand">
          Matched: {match.archetype}
        </h3>
        <p className="text-xs text-content-subtle mt-1">
          Confidence: {match.confidence}
        </p>
      </div>

      {/* Core Missing */}
      {audit.coreMissing.length > 0 && (
        <Section title={`Missing Core Cards (${audit.coreMissing.length})`}>
          {audit.coreMissing.map((item: CoreMissingItem) => (
            <div className="flex items-start gap-2 py-1.5" key={item.name}>
              <XCircle className="h-4 w-4 text-red-400 mt-0.5 shrink-0" />
              <div>
                <span className="font-medium">{item.name}</span>
                <span className="text-xs text-content-subtle ml-2">×{item.expectedCopies}</span>
                <p className="text-xs text-content-subtle">{item.reason}</p>
              </div>
            </div>
          ))}
        </Section>
      )}

      {/* Cluster Analysis */}
      {audit.clusterAnalysis.length > 0 && (
        <Section title="Functional Clusters">
          {audit.clusterAnalysis.map((item: ClusterAuditItem) => (
            <ClusterRow item={item} key={item.cluster.id} />
          ))}
        </Section>
      )}

      {/* Unusual Cards */}
      {audit.unusualCards.length > 0 && (
        <Section title={`Unusual Cards (${audit.unusualCards.length})`}>
          {audit.unusualCards.map((item: UnusualCardItem) => (
            <div className="flex items-start gap-2 py-1.5" key={item.name}>
              <AlertTriangle className="h-4 w-4 text-yellow-500 mt-0.5 shrink-0" />
              <div>
                <span className="font-medium">{item.name}</span>
                <p className="text-xs text-content-subtle">{item.note}</p>
              </div>
            </div>
          ))}
        </Section>
      )}

      {audit.coreMissing.length === 0 && audit.clusterAnalysis.every((c) => c.status === "complete") && (
        <div className="rounded-lg border border-green-500/30 bg-green-500/10 p-4 text-sm text-green-300">
          <CheckCircle2 className="inline h-4 w-4 mr-1" />
          This deck looks well-optimized for {match.archetype}!
        </div>
      )}
    </div>
  );
}

function BasilAuditResults({ basil }: { basil: BasilAuditResult }) {
  const statusColor = {
    "good": "text-green-400",
    "needs-work": "text-yellow-400",
    "warning": "text-red-400",
  };

  return (
    <div className="space-y-6" data-testid="basil-results">
      <div className="rounded-lg border border-border/50 bg-surface p-4">
        <h3 className="font-semibold">Generic Deck Health</h3>
        <p className="text-xs text-content-subtle mt-1">
          No archetype profile matched — showing generic composition analysis.
        </p>
        <p className={`text-sm font-medium mt-2 ${statusColor[basil.overall]}`}>
          Overall: {basil.overall}
        </p>
      </div>

      <BasilCategoryRow category={basil.drawSupporters} title="Draw Supporters" />
      <BasilCategoryRow category={basil.searchItems} title="Search / Consistency" />
      <BasilCategoryRow category={basil.gustEffects} title="Gust Effects" />
      <BasilCategoryRow category={basil.recoveryCards} title="Recovery" />
    </div>
  );
}

function BasilCategoryRow({ category, title }: { category: BasilCategory; title: string }) {
  const icon = category.status === "good"
    ? <CheckCircle2 className="h-4 w-4 text-green-500" />
    : category.status === "low"
      ? <AlertTriangle className="h-4 w-4 text-yellow-500" />
      : <XCircle className="h-4 w-4 text-red-400" />;

  return (
    <div className="rounded-lg border border-border/30 bg-surface-sunken/30 p-3">
      <div className="flex items-center gap-2">
        {icon}
        <span className="font-medium text-sm">{title}</span>
        <span className="ml-auto text-xs text-content-subtle">{category.count} copies</span>
      </div>
      <p className="text-xs text-content-subtle mt-1">Benchmark: {category.benchmark}</p>
      {category.found.length > 0 && (
        <p className="text-xs mt-1">Found: {category.found.join(", ")}</p>
      )}
    </div>
  );
}

function ClusterRow({ item }: { item: ClusterAuditItem }) {
  const statusIcon = item.status === "complete"
    ? <CheckCircle2 className="h-4 w-4 text-green-500" />
    : item.status === "partial"
      ? <AlertTriangle className="h-4 w-4 text-yellow-500" />
      : <XCircle className="h-4 w-4 text-red-400" />;

  return (
    <div className="rounded-lg border border-border/30 bg-surface-sunken/30 p-3">
      <div className="flex items-center gap-2">
        {statusIcon}
        <span className="font-medium text-sm">{item.cluster.role ?? `Cluster ${item.cluster.id}`}</span>
        <span className="ml-auto text-xs text-content-subtle capitalize">{item.status}</span>
      </div>
      {item.missingCards.length > 0 && (
        <div className="mt-2 pl-6 text-xs text-content-subtle">
          Missing: {item.missingCards.map((c) => `${c.name} ×${c.recommendedCopies}`).join(", ")}
        </div>
      )}
    </div>
  );
}

function Section({ children, title }: { children: React.ReactNode; title: string }) {
  return (
    <div>
      <h4 className="text-sm font-semibold text-content-subtle uppercase tracking-wide mb-2">{title}</h4>
      <div className="space-y-1">{children}</div>
    </div>
  );
}
