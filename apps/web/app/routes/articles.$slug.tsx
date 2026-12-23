import type { CardFace } from "@pokedojo/logic";
import type { LoaderFunctionArgs } from "react-router";

import { CardSearch, CardSearchLive } from "@pokedojo/db";
import { parseDecklist, toDecklist } from "@pokedojo/logic";
import { Callout, H1, H2, H3, H4, InlineCode, LogicNode, P, TextLink } from "@pokedojo/ui";
import { Effect } from "effect";
import fs from "fs";
import { ArrowLeft, Calendar, Tag } from "lucide-react";
import Markdown from "markdown-to-jsx";
import path from "path";
import { data, Link, useLoaderData } from "react-router";

import { JsonLd } from "~/components/json-ld";
import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { ArticleFigure } from "~/features/articles/ArticleFigure";
import { YouTubeEmbed } from "~/features/articles/YouTubeEmbed";
import { ArticleCardLink } from "~/features/card-detail/ArticleCardLink";
import { ArticleCardStrip } from "~/features/card-detail/ArticleCardStrip";
import { DeckList } from "~/features/decklist";
import {
  extractCardStripRefs,
  extractDecklistRefs,
  extractMarkdownCardRefs,
} from "~/features/decklist/extractDecklistRefs";
import { getDecklistFenceText } from "~/features/decklist/getDecklistFenceText";
import { parseArticleFile } from "~/lib/frontmatter";
import { buildMeta, SITE_URL } from "~/lib/meta";
import { runLoader } from "~/lib/run-effect";
import { articleJsonLd, breadcrumbJsonLd } from "~/lib/structured-data";

const MDXComponents = {
  a: TextLink,
  blockquote: ({ children }: { children: React.ReactNode }) => (
    <Callout className="my-6" title="Strategy Note" variant="info">
      {children}
    </Callout>
  ),
  Card: ArticleCard,
  CardStrip: ArticleCardStripFromLoader,
  code: InlineCode,
  Figure: ArticleFigure,
  h1: (props: Record<string, unknown>) => <H2 className="mt-8 mb-4" {...props} />,
  h2: (props: Record<string, unknown>) => <H3 className="mt-6 mb-2" {...props} />,
  h3: (props: Record<string, unknown>) => <H4 className="mt-4 mb-2" {...props} />,
  LogicNode,
  p: (props: Record<string, unknown>) => (
    <div className="leading-7 [&:not(:first-child)]:mt-6 text-content-secondary" {...props} />
  ),
  pre: ({ children, ...props }: Record<string, unknown> & { children: React.ReactNode }) => {
    const { decklistCards } = useLoaderData<typeof loader>();
    const decklistText = getDecklistFenceText(children);
    if (decklistText !== null) {
      return (
        <div className="my-8">
          <DeckList cards={decklistCards} decklist={toDecklist(parseDecklist(decklistText))} />
        </div>
      );
    }
    return (
      <pre
        className="my-6 overflow-x-auto rounded-lg border border-border bg-surface-raised p-4 font-mono text-sm leading-relaxed text-content-secondary [&>code]:bg-transparent [&>code]:px-0 [&>code]:py-0 [&>code]:font-normal [&>code]:text-content-primary"
        {...props}
      >
        {children}
      </pre>
    );
  },
  YouTube: YouTubeEmbed,
};

interface ArticleData {
  category: string;
  content: string;
  description: string;
  publishedAt: string;
  slug: string;
  title: string;
}

interface ArticleLoaderData {
  readonly article: ArticleData;
  readonly decklistCards: Record<string, CardFace>;
  readonly decklistError: null | string;
}

function ArticleCard({ children, ref: rawRef }: { children?: React.ReactNode; ref?: string }) {
  const { decklistCards } = useLoaderData<typeof loader>();
  return (
    <ArticleCardLink cards={decklistCards} ref={rawRef}>
      {children}
    </ArticleCardLink>
  );
}

function ArticleCardStripFromLoader({ refs }: { refs?: string }) {
  const { decklistCards } = useLoaderData<typeof loader>();
  return <ArticleCardStrip cards={decklistCards} refs={refs} />;
}

function collectorKey(localId: string): string {
  return /^\d+$/.test(localId) ? localId.replace(/^0+/, "") || "0" : localId;
}

export const loader = async ({ params }: LoaderFunctionArgs) => {
  const { slug } = params;

  if (!slug) {
    return Promise.reject(new Response("Not Found", { status: 404 }));
  }

  const articlesDir = path.join(process.cwd(), "app/content/articles");
  const filePath = path.join(articlesDir, `${slug}.mdx`);
  const fallbackPath = path.join(articlesDir, `${slug}.md`);

  const resolvedPath = fs.existsSync(filePath) ? filePath : fs.existsSync(fallbackPath) ? fallbackPath : null;

  if (!resolvedPath) {
    return Promise.reject(new Response("Not Found", { status: 404 }));
  }

  const { content, frontmatter } = parseArticleFile(resolvedPath);

  const article: ArticleData = {
    category: frontmatter.category,
    content,
    description: frontmatter.description,
    publishedAt: frontmatter.publishedAt,
    slug,
    title: frontmatter.title || slug,
  };

  // Extract card refs from markdown, dedupe by setCode-collectorNumber
  const refs = [
    ...extractDecklistRefs(content),
    ...extractMarkdownCardRefs(content),
    ...extractCardStripRefs(content),
  ];
  const uniqueRefs = Array.from(
    new Map(refs.map((r) => [`${r.setCode}-${r.collectorNumber}`, r])).values(),
  );

  // Resolve card faces server-side via CardSearch
  const program = Effect.gen(function* () {
    const search = yield* CardSearch;
    const results = yield* search.getByRefs(uniqueRefs);
    const cards: Record<string, CardFace> = {};
    for (const r of results) {
      if (r.liveCode !== null && r.localId !== null) {
        cards[`${r.liveCode}-${collectorKey(r.localId)}`] = r;
      }
    }
    return { decklistCards: cards, decklistError: null } satisfies Pick<ArticleLoaderData, "decklistCards" | "decklistError">;
  }).pipe(
    Effect.catchTag("AmbiguousLiveCodeError", () =>
      Effect.succeed({
        decklistCards: {},
        decklistError: "Set data conflict — a TCG Live set code maps to more than one set.",
      } satisfies Pick<ArticleLoaderData, "decklistCards" | "decklistError">),
    ),
  );

  const { decklistCards, decklistError } = await runLoader(program.pipe(Effect.provide(CardSearchLive)), {
    spanName: "loader.article-decklist",
  });

  return data(
    { article, decklistCards, decklistError },
    { headers: { "Cache-Control": "public, max-age=3600, s-maxage=86400" } },
  );
};

export default function ArticleDetail() {
  const { article, decklistError } = useLoaderData<typeof loader>();

  return (
    <div className="min-h-screen bg-background text-foreground selection:bg-brand/30">
      <JsonLd data={articleJsonLd({
        description: article.description,
        publishedAt: article.publishedAt,
        title: article.title,
        url: `${SITE_URL}/articles/${article.slug}`,
      })} />
      <JsonLd data={breadcrumbJsonLd([
        { name: "Home", url: SITE_URL },
        { name: "Articles", url: `${SITE_URL}/articles` },
        { name: article.title },
      ])} />
      <main className="container mx-auto max-w-6xl px-6 py-12">
        {/* Back Link */}
        <Link
          className="mb-8 inline-flex items-center gap-2 text-sm font-medium text-brand hover:underline"
          to="/articles"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Articles
        </Link>

        {/* Article Header */}
        <div className="mb-12">
          <div className="mb-6 flex flex-wrap items-center gap-4">
            <span className="flex items-center gap-1 rounded-full bg-surface-raised px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-content-subtle border border-border/50">
              <Tag className="h-3 w-3 text-brand" />
              {article.category}
            </span>
            {article.publishedAt && (
              <span className="flex items-center gap-1 text-xs font-medium text-content-subtle">
                <Calendar className="h-3 w-3" />
                {article.publishedAt}
              </span>
            )}
          </div>
          <H1 className="max-w-4xl">{article.title}</H1>
          <P className="mt-4 max-w-3xl text-lg opacity-80">{article.description}</P>
        </div>

        {decklistError !== null ? (
          <Callout className="mb-6" title="Set data conflict" variant="critical">
            {decklistError}
          </Callout>
        ) : null}

        {/* Article Content */}
        <article className="prose prose-invert max-w-none">
          <Markdown options={{ overrides: MDXComponents }}>
            {article.content}
          </Markdown>
        </article>

        {/* Bottom Navigation */}
        <div className="mt-16 border-t border-border/30 pt-8">
          <Link
            className="inline-flex items-center gap-2 text-sm font-medium text-brand hover:underline"
            to="/articles"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Articles
          </Link>
        </div>
      </main>
    </div>
  );
}

export function ErrorBoundary() {
  return <RouteErrorBoundary backTo={{ href: "/articles", label: "Back to Articles" }} />;
}

export function meta({ loaderData }: { loaderData: undefined | { article: { description: string; slug: string; title: string; } } }) {
  if (!loaderData?.article) return [{ title: "Article Not Found | PokeDojo" }];
  return buildMeta({
    description: loaderData.article.description,
    title: loaderData.article.title,
    url: `${SITE_URL}/articles/${loaderData.article.slug}`,
  });
}
