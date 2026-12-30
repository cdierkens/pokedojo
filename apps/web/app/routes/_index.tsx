import { addToWaitlist, ScopedDb, ScopedDbLive } from "@pokedojo/db";
import { Badge, ButtonLink, EmptyState, H1, H2, H3, P, Panel } from "@pokedojo/ui";
import { Effect, Either, Schema } from "effect";
import fs from "fs";
import {
  ArrowRight,
  BookOpen,
  ClipboardCheck,
  FileText,
  Hammer,
  Newspaper,
  Search,
  Wrench,
} from "lucide-react";
import path from "path";
import { type ActionFunctionArgs, type LoaderFunctionArgs } from "react-router";
import { data, Link, useLoaderData } from "react-router";

import { JsonLd } from "~/components/json-ld";
import { selectRecentArticles } from "~/features/home/home-articles";
import {
  type NewsletterSignupResult,
  NewsletterSignupSchema,
} from "~/features/home/newsletter-signup";
import { NewsletterSignupForm } from "~/features/home/NewsletterSignupForm";
import { parseArticleFile } from "~/lib/frontmatter";
import { buildMeta, SITE_URL } from "~/lib/meta";
import { requireFormData } from "~/lib/request-body";
import { organizationJsonLd, webSiteJsonLd } from "~/lib/structured-data";

interface ArticlePreview {
  category: string;
  description: string;
  publishedAt: string;
  slug: string;
  title: string;
}

const HOME_DESCRIPTION =
  "Free Pokémon TCG deck tools, card search, guides, and strategy articles for competitive players.";

const TOOL_CARDS = [
  {
    description:
      "Ask for cards by what they do: find healers, energy accelerators, disruption, and more.",
    href: "/toolbelt/card-search",
    icon: Search,
    title: "Card Search",
  },
  {
    description:
      "Paste a TCG Live deck export and see which cards are Standard-legal, rotated, or have legal reprints.",
    href: "/toolbelt/deck-check",
    icon: ClipboardCheck,
    title: "Deck Legality Check",
  },
  {
    description:
      "Save your decks and review pasted PTCG Live game logs turn by turn, with matchup stats across your builds.",
    href: "/toolbelt/workshop",
    icon: Hammer,
    title: "Deck Workshop",
  },
] as const;

const SURFACE_LINKS = [
  {
    description: "Build, Learn, and Play guides plus the glossary.",
    href: "/academy",
    icon: BookOpen,
    title: "Academy",
  },
  {
    description: "Strategy articles, deck breakdowns, and tournament recaps.",
    href: "/articles",
    icon: FileText,
    title: "Articles",
  },
  {
    description: "Weekly competitive updates and past issues.",
    href: "/newsletter",
    icon: Newspaper,
    title: "Newsletter",
  },
  {
    description: "Every free deck tool in one place.",
    href: "/toolbelt",
    icon: Wrench,
    title: "Toolbelt",
  },
] as const;

export async function action({ request }: ActionFunctionArgs): Promise<NewsletterSignupResult> {
  const formData = await requireFormData(request);
  const rawEmail = formData.get("email");
  const email = typeof rawEmail === "string" ? rawEmail : "";
  const decoded = await Effect.runPromise(
    Effect.either(Schema.decodeUnknown(NewsletterSignupSchema)({ email })),
  );

  if (Either.isLeft(decoded)) {
    return {
      error:
        email.trim().length === 0 ? "Enter your email address." : "Enter a valid email address.",
      status: "invalid",
    };
  }

  const program = Effect.gen(function* () {
    const scopedDb = yield* ScopedDb;
    const result = yield* addToWaitlist(scopedDb, decoded.right.email);
    return { email: result.email, status: "success" as const };
  }).pipe(
    Effect.provide(ScopedDbLive),
    Effect.catchAll((error) =>
      Effect.logWarning(`newsletter signup failed: ${error.message}`).pipe(
        Effect.as({
          error: "We couldn't subscribe you right now. Please try again in a moment.",
          status: "error" as const,
        }),
      ),
    ),
  );

  return Effect.runPromise(program);
}

export const loader = async (_args: LoaderFunctionArgs) => {
  const articlesDir = path.join(process.cwd(), "app/content/articles");

  if (!fs.existsSync(articlesDir)) {
    const recentArticles: ArticlePreview[] = [];
    return data(
      { recentArticles },
      { headers: { "Cache-Control": "public, max-age=3600, s-maxage=86400" } },
    );
  }

  const allArticles: ArticlePreview[] = fs
    .readdirSync(articlesDir)
    .filter((file) => file.endsWith(".mdx") || file.endsWith(".md"))
    .map((file) => {
      const filePath = path.join(articlesDir, file);
      const { frontmatter } = parseArticleFile(filePath);
      const slug = file.replace(/\.(mdx|md)$/, "");
      return {
        category: frontmatter.category,
        description: frontmatter.description,
        publishedAt: frontmatter.publishedAt,
        slug,
        title: frontmatter.title || slug,
      };
    });

  return data(
    { recentArticles: selectRecentArticles(allArticles) },
    { headers: { "Cache-Control": "public, max-age=3600, s-maxage=86400" } },
  );
};

export default function Index() {
  const { recentArticles } = useLoaderData<typeof loader>();

  return (
    <div className="bg-background text-foreground">
      <JsonLd data={webSiteJsonLd()} />
      <JsonLd data={organizationJsonLd()} />

      <section className="px-4 pt-20 pb-16 sm:px-6">
        <div className="mx-auto flex max-w-4xl flex-col items-center gap-6 text-center">
          <Badge variant="brand">Free competitive Pokémon TCG prep</Badge>
          <H1 className="max-w-3xl text-4xl font-extrabold tracking-tight sm:text-5xl">
            Build better decks. Make the right play.
          </H1>
          <P className="max-w-2xl text-lg">
            Free tools and guides for competitive Pokémon TCG players: search cards by function,
            check deck legality, review battle logs, and learn the skills behind every matchup.
          </P>
          <div className="flex flex-col gap-3 sm:flex-row">
            <ButtonLink className="group gap-2" href="/toolbelt" size="lg" variant="brand">
              Explore the Toolbelt
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
            </ButtonLink>
            <ButtonLink className="group gap-2" href="/academy" size="lg" variant="outline">
              Start with the Academy
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
            </ButtonLink>
          </div>
        </div>
      </section>

      <section
        aria-labelledby="tools-heading"
        className="border-t border-border/30 bg-surface-sunken/30 px-4 py-16 sm:px-6"
      >
        <div className="container mx-auto max-w-6xl">
          <div className="mb-10 max-w-2xl">
            <H2 className="border-none pb-0 text-3xl font-bold tracking-tight sm:text-4xl" id="tools-heading">
              Free tools for tournament prep
            </H2>
            <P className="mt-3">
              Do the deck work faster with search, legality checks, and game-log review built for
              competitive play.
            </P>
          </div>
          <div className="grid gap-6 md:grid-cols-3">
            {TOOL_CARDS.map((tool) => (
              <Link
                className="group block h-full rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                key={tool.href}
                to={tool.href}
              >
                <Panel className="h-full transition-colors group-hover:border-brand/50">
                  <div className="mb-4 inline-flex rounded-lg bg-brand/10 p-2.5 text-brand">
                    <tool.icon className="h-6 w-6" />
                  </div>
                  <H3 className="text-xl transition-colors group-hover:text-brand">{tool.title}</H3>
                  <P className="mt-2 text-sm text-content-subtle">{tool.description}</P>
                </Panel>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section aria-labelledby="surfaces-heading" className="border-t border-border/30 px-4 py-16 sm:px-6">
        <div className="container mx-auto max-w-6xl">
          <div className="mb-10 max-w-2xl">
            <H2 className="border-none pb-0 text-3xl font-bold tracking-tight sm:text-4xl" id="surfaces-heading">
              More from PokeDojo
            </H2>
            <P className="mt-3">Learn the fundamentals, read the meta, and stay current between events.</P>
          </div>
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {SURFACE_LINKS.map((surface) => (
              <Link
                className="group block h-full rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                key={surface.href}
                to={surface.href}
              >
                <Panel className="h-full transition-colors group-hover:border-brand/50">
                  <div className="mb-4 inline-flex rounded-lg bg-brand/10 p-2.5 text-brand">
                    <surface.icon className="h-5 w-5" />
                  </div>
                  <H3 className="text-lg transition-colors group-hover:text-brand">{surface.title}</H3>
                  <P className="mt-2 text-sm text-content-subtle">{surface.description}</P>
                </Panel>
              </Link>
            ))}
          </div>
        </div>
      </section>

      <section
        aria-labelledby="articles-heading"
        className="border-t border-border/30 bg-surface-sunken/30 px-4 py-16 sm:px-6"
      >
        <div className="container mx-auto max-w-6xl">
          <div className="mb-10 max-w-2xl">
            <H2 className="border-none pb-0 text-3xl font-bold tracking-tight sm:text-4xl" id="articles-heading">
              Latest articles
            </H2>
            <P className="mt-3">Recent strategy articles and tournament recaps.</P>
          </div>

          {recentArticles.length > 0 ? (
            <div className="grid gap-6 md:grid-cols-3">
              {recentArticles.map((article) => (
                <Link
                  className="group block h-full rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                  key={article.slug}
                  to={`/articles/${article.slug}`}
                >
                  <Panel className="flex h-full flex-col transition-colors group-hover:border-brand/50">
                    <Badge className="mb-3 self-start" variant="secondary">
                      {article.category}
                    </Badge>
                    <H3 className="text-xl transition-colors group-hover:text-brand">{article.title}</H3>
                    <P className="mt-2 flex-grow text-sm text-content-subtle">{article.description}</P>
                    <div className="mt-4 flex items-center gap-2 text-sm font-medium text-brand">
                      Read article
                      <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                    </div>
                  </Panel>
                </Link>
              ))}
            </div>
          ) : (
            <EmptyState
              className="rounded-xl border border-border/30 bg-surface-raised/50"
              description="New strategy articles will appear here when published."
              icon={<FileText className="h-5 w-5" />}
              title="No articles yet"
            />
          )}
        </div>
      </section>

      <section
        aria-labelledby="newsletter-heading"
        className="border-t border-border/30 px-4 py-16 sm:px-6"
      >
        <div className="container mx-auto max-w-4xl">
          <Panel className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
            <div className="max-w-xl">
              <H2
                className="border-none pb-0 text-3xl font-bold tracking-tight sm:text-4xl"
                id="newsletter-heading"
              >
                Get the Dojo Dispatch
              </H2>
              <P className="mt-3">
                The Dojo Dispatch is a weekly email covering competitive Pokémon TCG stories, deck
                notes, and meta shifts.
              </P>
              <P className="mt-2 text-sm text-content-subtle">
                By subscribing, you confirm you want to receive the Dojo Dispatch newsletter at this
                email address. Every issue includes an unsubscribe link.
              </P>
            </div>
            <div className="w-full md:max-w-sm">
              <NewsletterSignupForm />
            </div>
          </Panel>
        </div>
      </section>
    </div>
  );
}

export function meta() {
  return buildMeta({
    description: HOME_DESCRIPTION,
    noSuffix: true,
    title: "PokeDojo — Master Every Matchup",
    type: "website",
    url: SITE_URL,
  });
}
