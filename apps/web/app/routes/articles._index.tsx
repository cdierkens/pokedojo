import { BrandLogo, Button, H1, H2, P } from "@pokedojo/ui";
import fs from "fs";
import { ArrowRight, BookOpen, Calendar } from "lucide-react";
import path from "path";
import { type LoaderFunctionArgs } from "react-router";
import { Link, useLoaderData } from "react-router";

import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { parseArticleFile } from "~/lib/frontmatter";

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

export const loader = async (_args: LoaderFunctionArgs) => {
  const articlesDir = path.join(process.cwd(), "app/content/articles");

  if (!fs.existsSync(articlesDir)) {
    return { articles: [] };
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

  return { articles };
};

export default function ArticlesIndex() {
  const { articles } = useLoaderData<typeof loader>();

  return (
    <div className="min-h-screen bg-background text-foreground selection:bg-brand/30">
      {/* Header */}
      <header className="sticky top-0 z-50 border-b border-border/50 bg-background/80 backdrop-blur-md">
        <div className="container mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <Link className="flex items-center gap-2" to="/">
            <BrandLogo className="h-8 w-8" />
            <span className="text-lg font-bold tracking-tight text-brand uppercase">PokeDojo</span>
          </Link>
          <nav className="hidden md:flex items-center gap-6">
            <Link className="text-sm font-medium text-content-subtle hover:text-brand transition-colors" to="/glossary">Glossary</Link>
            <Link className="text-sm font-medium text-brand" to="/articles">Articles</Link>
            <Button size="sm" variant="secondary">Laboratory</Button>
          </nav>
        </div>
      </header>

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
      </main>
    </div>
  );
}
