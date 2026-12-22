import type { SourceHealth, SourceStatus } from "@pokedojo/types";
import type { LoaderFunctionArgs } from "react-router";

import { IngestStatusQueries, IngestStatusQueriesLayer } from "@pokedojo/db";
import { Badge, Callout, Panel } from "@pokedojo/ui";
import { Effect } from "effect";
import { Link, useLoaderData } from "react-router";

import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { CopyBlock } from "~/features/showcase/CopyBlock";
import {
  CLI_COMMANDS,
  DECKLISTS,
  GAME_LOGS,
  SEARCH_QUERIES,
  SOURCE_CATALOG,
  TALKING_POINTS,
} from "~/features/showcase/demo-artifacts";
import { getVerifiedEmail } from "~/lib/auth/identity.server";
import { buildMeta, SITE_URL } from "~/lib/meta";
import { runLoader } from "~/lib/run-effect";

const HEALTH_VARIANT: Readonly<Record<SourceHealth, "caution" | "critical" | "info" | "positive">> = {
  failing: "critical",
  healthy: "positive",
  running: "info",
  stale: "caution",
};

const HEALTH_LABEL: Readonly<Record<SourceHealth, string>> = {
  failing: "failing",
  healthy: "healthy",
  running: "running",
  stale: "stale",
};

const formatOutputAge = (isoDate: null | string, nowMs: number): string => {
  if (!isoDate) return "none recent";
  const diff = nowMs - new Date(isoDate).getTime();
  const hours = Math.floor(diff / (1000 * 60 * 60));
  if (hours < 1) {
    const minutes = Math.floor(diff / (1000 * 60));
    return `${minutes}m ago`;
  }
  if (hours < 48) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
};

export function ErrorBoundary() {
  return <RouteErrorBoundary backTo={{ href: "/", label: "Back to home" }} />;
}

export async function loader({ request }: LoaderFunctionArgs) {
  const ownerEmail = process.env.SHOWCASE_OWNER_EMAIL;
  const email = await getVerifiedEmail(request);
  if (ownerEmail === undefined || email === null || email !== ownerEmail) {
    // eslint-disable-next-line no-restricted-syntax -- React Router requires throwing Response for route-level 404s
    throw new Response("Not found", { status: 404 });
  }

  const program = Effect.gen(function* () {
    const queries = yield* IngestStatusQueries;
    return yield* queries.listSourceStatus();
  });

  const status = await runLoader(program.pipe(Effect.provide(IngestStatusQueriesLayer)), {
    spanName: "loader.showcase",
  });
  return { now: new Date().toISOString(), status };
}

export function meta() {
  return [
    ...buildMeta({
      description: "The data + AI engine under competitive Pokémon TCG — ingest sources, hybrid search, and the card classifier.",
      noSuffix: true,
      title: "Showcase",
      type: "website",
      url: `${SITE_URL}/showcase`,
    }),
    { content: "noindex", name: "robots" },
  ];
}

export default function ShowcaseRoute() {
  const { now, status } = useLoaderData<typeof loader>();
  const statusBySource = new Map(status.map((s) => [s.source, s]));
  const nowMs = new Date(now).getTime();

  return (
    <div className="container mx-auto max-w-5xl px-6 py-12">
      <Link className="text-sm text-content-subtle transition-colors hover:text-brand" to="/">
        ← Home
      </Link>

      <header className="mb-10 mt-3">
        <p className="text-sm font-bold uppercase tracking-widest text-brand">Showcase</p>
        <h1 className="mt-2 text-4xl font-extrabold tracking-tight">PokeDojo — the engine</h1>
        <p className="mt-3 max-w-2xl text-content-subtle">
          The data + AI layer under competitive Pokémon TCG. The website is one surface on it — this page is the tour.
        </p>
      </header>

      <OracleSection nowMs={nowMs} statusBySource={statusBySource} />

      <div className="grid gap-8 lg:grid-cols-2">
        <CardSearchSection />
        <BattleLogSection />
      </div>

      <ClassifierSection />
      <CliSection />
      <SiteAsProof />
    </div>
  );
}

function BattleLogSection() {
  return (
    <section className="mb-14">
      <SectionHeading kicker="Crown jewel · live" title="Battle-log parser" />
      <p className="mb-4 max-w-prose text-sm text-content-subtle">
        We reverse-engineered PTCG Live&apos;s log format (227 templates, a provably finite language) into a parser
        that runs in the Workshop: paste a log, it detects both players and the opponent&apos;s archetype from the
        cards they played. Try it in <a className="text-brand underline hover:no-underline" href={`${SITE_URL}/toolbelt/workshop`} rel="noreferrer" target="_blank">the Workshop</a>.
      </p>
      <div className="space-y-3">
        {GAME_LOGS.map((log) => (
          <div className="space-y-2" key={log.name}>
            <h3 className="font-semibold">{log.name}</h3>
            <p className="text-xs text-content-subtle">{log.note}</p>
            <CopyBlock label="Copy log" value={log.body} />
          </div>
        ))}
      </div>
    </section>
  );
}

function CardSearchSection() {
  return (
    <section className="mb-14">
      <SectionHeading kicker="Crown jewel · live" title="Hybrid card search" />
      <p className="mb-4 max-w-prose text-sm text-content-subtle">
        Free text → Gemini query-parse → dense embeddings (brute-force cosine over a GCS blob) + sparse tokens +
        structured facets + meta play-rate, fused with query &quot;tilt&quot;. Typing a sentence auto-selects the filter
        chips. All live: <a className="text-brand underline hover:no-underline" href={`${SITE_URL}/toolbelt/card-search`} rel="noreferrer" target="_blank">card search</a>.
      </p>
      <div className="space-y-3">
        {SEARCH_QUERIES.map((q) => (
          <div className="space-y-1" key={q.query}>
            <p className="text-xs text-content-subtle">{q.result}</p>
            <CopyBlock label="Copy query" value={q.query} />
          </div>
        ))}
      </div>
    </section>
  );
}

function ClassifierSection() {
  return (
    <section className="mb-14">
      <SectionHeading kicker="The classifier" title="How search knows what a card does" />
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {TALKING_POINTS.map((point) => (
          <Panel className="space-y-2" key={point.title}>
            <h3 className="font-semibold">{point.title}</h3>
            <p className="text-sm text-content-subtle">{point.body}</p>
          </Panel>
        ))}
      </div>
      <div className="mt-4">
        <Callout title="Try it live">
          Run <code className="font-mono text-xs">pnpm ops cards --eval-functions</code> to watch the golden eval
          gate the classifier against its 14 labeled cases.
        </Callout>
      </div>
    </section>
  );
}

function CliSection() {
  return (
    <section className="mb-14">
      <SectionHeading kicker="The CLI" title="Copy-paste commands" />
      <div className="space-y-3">
        {CLI_COMMANDS.map((cmd) => (
          <div className="space-y-1" key={cmd.title}>
            <h3 className="font-semibold">{cmd.title}</h3>
            <p className="text-xs text-content-subtle">{cmd.note}</p>
            <CopyBlock value={cmd.command} />
          </div>
        ))}
      </div>
      <div className="mt-6 space-y-3">
        {DECKLISTS.map((deck) => (
          <div className="space-y-1" key={deck.name}>
            <h3 className="font-semibold">{deck.name}</h3>
            <p className="text-xs text-content-subtle">{deck.note}</p>
            <CopyBlock value={deck.body} />
          </div>
        ))}
      </div>
    </section>
  );
}

function OracleSection({
  nowMs,
  statusBySource,
}: {
  nowMs: number;
  statusBySource: ReadonlyMap<string, SourceStatus>;
}) {
  return (
    <section className="mb-14">
      <SectionHeading kicker="The Oracle" title="18 ingest sources → BigQuery → LLM transformers → Firestore" />
      <p className="mb-4 max-w-3xl text-sm text-content-subtle">
        A distributed Effect-TS worker dispatches one Cloud Task per work item, chained pass-by-pass with a
        self-healing reconciliation sweep. Eight queues isolate rate limits per upstream website. Live health
        comes straight from the run tracker.
      </p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {SOURCE_CATALOG.map((source) => {
          const tracked = source.tracked ? statusBySource.get(source.id) : undefined;
          return (
            <Panel className="space-y-2" key={source.id}>
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-semibold">{source.name}</h3>
                {tracked ? (
                  <div className="flex items-center gap-2">
                    {tracked.output.state === "zero-output" ? (
                      <Badge variant="critical">
                        zero output · {formatOutputAge(tracked.output.lastOutputAt, nowMs)}
                      </Badge>
                    ) : tracked.output.state === "quiet" ? (
                      <Badge>quiet · {formatOutputAge(tracked.output.lastOutputAt, nowMs)}</Badge>
                    ) : null}
                    <Badge variant={HEALTH_VARIANT[tracked.health]}>{HEALTH_LABEL[tracked.health]}</Badge>
                  </div>
                ) : (
                  <Badge>not monitored</Badge>
                )}
              </div>
              <p className="text-xs text-content-subtle">{source.description}</p>
              <p className="font-mono text-[10px] uppercase tracking-wide text-content-secondary">{source.id}</p>
            </Panel>
          );
        })}
      </div>
    </section>
  );
}

function SectionHeading({ kicker, title }: { kicker: string; title: string }) {
  return (
    <div className="mb-5">
      <p className="text-xs font-bold uppercase tracking-widest text-brand">{kicker}</p>
      <h2 className="mt-1 text-2xl font-bold tracking-tight">{title}</h2>
    </div>
  );
}

function SiteAsProof() {
  return (
    <section className="mb-6">
      <SectionHeading kicker="The site as proof" title="The data layer, surfacing" />
      <ul className="list-none space-y-2 text-sm text-content-subtle">
        <li>
          <a className="text-brand underline hover:no-underline" href={`${SITE_URL}/toolbelt/card-search`} rel="noreferrer" target="_blank">Card Search</a> — the classifier + parser in a real product.
        </li>
        <li>
          <a className="text-brand underline hover:no-underline" href={`${SITE_URL}/toolbelt/deck-check`} rel="noreferrer" target="_blank">Deck Check</a> — instant Standard/Expanded legality over the card registry.
        </li>
        <li>
          <a className="text-brand underline hover:no-underline" href={`${SITE_URL}/toolbelt/deck-audit`} rel="noreferrer" target="_blank">Deck Audit</a> — 7-axis strategic identity radar against archetype profiles.
        </li>
        <li>
          <a className="text-brand underline hover:no-underline" href={`${SITE_URL}/toolbelt/workshop`} rel="noreferrer" target="_blank">Workshop</a> — the battle-log parser, versioned decks, matchup dossiers vs. community win-rates.
        </li>
      </ul>
    </section>
  );
}