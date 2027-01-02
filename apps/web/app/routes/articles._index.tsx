import { H1, H2, P } from "@pokedojo/ui";
import fs from "fs";
import { ArrowRight, BookOpen, Calendar } from "lucide-react";
import path from "path";
import { type LoaderFunctionArgs } from "react-router";
import { data, Link, useLoaderData } from "react-router";

import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { NewsletterSignupPanel } from "~/features/newsletter/NewsletterSignupPanel";
import { parseArticleFile } from "~/lib/frontmatter";
import { buildMeta, SITE_URL } from "~/lib/meta";

export { newsletterSignupAction as action } from "~/features/newsletter/newsletter-signup-action.server";
export { newsletterSignupShouldRevalidate as shouldRevalidate } from "~/features/newsletter/newsletter-signup-revalidation";

interface ArticleMeta {
  category: string;
  description: string;
  publishedAt: string;
  slug: string;
  title: string;
}

export function ErrorBoundary() {
  return <RouteErrorBoundary backTo={{ href: "/", label: "Back to home" }} />;
}

export function meta() {
  return buildMeta({
    description: "Strategy guides, deck analyses, and competitive insights for Pokémon TCG players.",
    title: "Articles",
    url: `${SITE_URL}/articles`,
  });
}

export const loader = async (_args: LoaderFunctionArgs) => {
  const articlesDir = path.join(process.cwd(), "app/content/articles");

  if (!fs.existsSync(articlesDir)) {
    return data(
      { articles: [] },
      { headers: { "Cache-Control": "public, max-age=3600, s-maxage=86400" } },
    );
  }

  const articles: ArticleMeta[] = fs.readdirSync(articlesDir)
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
    })
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));

  return data(
    { articles },
    { headers: { "Cache-Control": "public, max-age=3600, s-maxage=86400" } },
  );
};

export default function ArticlesIndex() {
  const { articles } = useLoaderData<typeof loader>();

  return (
    <div className="min-h-screen bg-background text-foreground selection:bg-brand/30">
      <main className="container mx-auto max-w-6xl px-6 py-12">
        {/* Hero Section */}
        <div className="mb-16 flex flex-col gap-6 text-center md:text-left">
          <div className="inline-flex items-center gap-2 self-center rounded-full bg-surface-raised px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-content-subtle border border-border/50 md:self-start">
            <BookOpen className="h-3 w-3 text-brand" />
            Strategic Insights
          </div>
          <H1 className="max-w-3xl">The <span className="text-brand underline decoration-brand/30">Articles.</span></H1>
          <P className="max-w-2xl text-lg opacity-80">
            Deep dives into competitive TCG strategy, deck analysis, and meta breakdowns from the PokeDojo.
          </P>
        </div>

        {/* Articles Grid */}
        {articles.length > 0 ? (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {articles.map((article) => (
              <Link
                className="group flex flex-col rounded-xl border border-border/50 bg-surface-raised p-6 transition-all hover:border-brand/50 hover:shadow-lg hover:shadow-brand/5"
                key={article.slug}
                to={`/articles/${article.slug}`}
              >
                <div className="mb-4 flex items-center justify-between">
                  <span className="rounded-full bg-surface-sunken px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-content-subtle border border-border/50">
                    {article.category}
                  </span>
                  {article.publishedAt && (
                    <span className="flex items-center gap-1 text-[10px] font-medium text-content-subtle">
                      <Calendar className="h-3 w-3" />
                      {article.publishedAt}
                    </span>
                  )}
                </div>
                <H2 className="mb-3 border-none pb-0 text-xl group-hover:text-brand transition-colors">
                  {article.title}
                </H2>
                <P className="mb-4 flex-grow text-sm opacity-80">
                  {article.description}
                </P>
                <div className="flex items-center gap-2 text-sm font-medium text-brand">
                  Read Article
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                </div>
              </Link>
            ))}
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center py-20 text-center border-2 border-dashed border-border/50 rounded-2xl bg-surface-subdued">
            <BookOpen className="mb-4 h-12 w-12 text-content-subtle opacity-20" />
            <H2 className="mb-2">No Articles Yet</H2>
            <P>Articles will appear here once they are added to the content directory.</P>
          </div>
        )}

        <section aria-labelledby="newsletter-heading" className="mt-16">
          <NewsletterSignupPanel />
        </section>
      </main>
    </div>
  );
}
