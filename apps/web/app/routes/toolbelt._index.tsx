import { Activity, ClipboardCheck, Hammer, Search, Wrench } from "lucide-react";
import { Link, type LoaderFunctionArgs, useLoaderData } from "react-router";

import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { isEnabled } from "~/lib/feature-flags.server";
import { buildMeta, SITE_URL } from "~/lib/meta";

export function ErrorBoundary() {
  return <RouteErrorBoundary backTo={{ href: "/", label: "Back to home" }} />;
}

export async function loader({ request }: LoaderFunctionArgs) {
  const deckRadarEnabled = await isEnabled("deck-radar", request);
  return { deckRadarEnabled };
}

export function meta() {
  return buildMeta({
    description: "Free tools for competitive Pokémon TCG players. Check legality, validate decks, and prep for tournament day.",
    title: "Toolbelt",
    url: `${SITE_URL}/toolbelt`,
  });
}

export default function ToolbeltIndex() {
  const { deckRadarEnabled } = useLoaderData<typeof loader>();
  return (
    <div className="container mx-auto px-6 py-12 max-w-4xl">
      <div className="mb-10">
        <h1 className="text-3xl font-bold tracking-tight">
          <Wrench className="inline-block mr-2 h-7 w-7 text-brand" />
          Toolbelt
        </h1>
        <p className="mt-2 text-content-subtle text-lg">
          Free tools for competitive Pokémon TCG players. Check legality, validate decks, and prep for tournament day.
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Link
          className="group rounded-xl border border-border/50 bg-surface-raised p-6 hover:border-brand/50 hover:shadow-lg transition-all"
          to="/toolbelt/deck-check"
        >
          <div className="flex items-center gap-3 mb-3">
            <div className="rounded-lg bg-brand/10 p-2.5">
              <ClipboardCheck className="h-6 w-6 text-brand" />
            </div>
            <h2 className="text-xl font-semibold group-hover:text-brand transition-colors">
              Deck Legality Check
            </h2>
          </div>
          <p className="text-content-subtle text-sm leading-relaxed">
            Paste your TCG Live deck export and instantly see which cards are 
            Standard-legal, which have rotated, and whether legal reprints exist.
          </p>
        </Link>

        {deckRadarEnabled ? (
          <Link
            className="group rounded-xl border border-border/50 bg-surface-raised p-6 hover:border-brand/50 hover:shadow-lg transition-all"
            to="/toolbelt/deck-audit"
          >
            <div className="flex items-center gap-3 mb-3">
              <div className="rounded-lg bg-brand/10 p-2.5">
                <Activity className="h-6 w-6 text-brand" />
              </div>
              <h2 className="text-xl font-semibold group-hover:text-brand transition-colors">
                Deck Health Audit
              </h2>
            </div>
            <p className="text-content-subtle text-sm leading-relaxed">
              Analyze your deck against archetype profiles from tournament data —
              find missing staples, incomplete combos, and unusual tech choices.
            </p>
          </Link>
        ) : null}

        <Link
          className="group rounded-xl border border-border/50 bg-surface-raised p-6 hover:border-brand/50 hover:shadow-lg transition-all"
          to="/toolbelt/workshop"
        >
          <div className="flex items-center gap-3 mb-3">
            <div className="rounded-lg bg-brand/10 p-2.5">
              <Hammer className="h-6 w-6 text-brand" />
            </div>
            <h2 className="text-xl font-semibold group-hover:text-brand transition-colors">
              Deck Workshop
            </h2>
          </div>
          <p className="text-content-subtle text-sm leading-relaxed">
            Save your decks and review pasted PTCG Live game logs turn-by-turn.
            Works offline, syncs when you're online.
          </p>
        </Link>

        <Link
          className="group rounded-xl border border-border/50 bg-surface-raised p-6 hover:border-brand/50 hover:shadow-lg transition-all"
          to="/toolbelt/card-search"
        >
          <div className="flex items-center gap-3 mb-3">
            <div className="rounded-lg bg-brand/10 p-2.5">
              <Search className="h-6 w-6 text-brand" />
            </div>
            <h2 className="text-xl font-semibold group-hover:text-brand transition-colors">
              Card Search
            </h2>
          </div>
          <p className="text-content-subtle text-sm leading-relaxed">
            Search the Standard card pool by function — find healers, energy
            accelerators, disruption, and more.
          </p>
        </Link>
      </div>
    </div>
  );
}
