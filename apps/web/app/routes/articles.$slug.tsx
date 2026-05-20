import { type LoaderFunctionArgs } from "react-router";
import { useLoaderData, Link } from "react-router";
import fs from "fs";
import path from "path";
import matter from "gray-matter";
import Markdown from "markdown-to-jsx";
import { H1, H2, H3, H4, P, InlineCode, Callout, LogicNode, Button, BrandLogo } from "@pokedojo/ui";
import { ArrowLeft, Calendar, Tag } from "lucide-react";

const MDXComponents = {
  h1: (props: Record<string, unknown>) => <H2 className="mt-8 mb-4" {...props} />,
  h2: (props: Record<string, unknown>) => <H3 className="mt-6 mb-2" {...props} />,
  h3: (props: Record<string, unknown>) => <H4 className="mt-4 mb-2" {...props} />,
  p: P,
  code: InlineCode,
  blockquote: ({ children }: { children: React.ReactNode }) => (
    <Callout variant="info" title="Strategy Note" className="my-6">
      {children}
    </Callout>
  ),
  LogicNode,
};

interface ArticleData {
  slug: string;
  title: string;
  category: string;
  description: string;
  publishedAt: string;
  content: string;
}

export const loader = async ({ params }: LoaderFunctionArgs) => {
  const { slug } = params;

  if (!slug) {
    throw new Response("Not Found", { status: 404 });
  }

  const articlesDir = path.join(process.cwd(), "app/content/articles");
  const filePath = path.join(articlesDir, `${slug}.mdx`);
  const fallbackPath = path.join(articlesDir, `${slug}.md`);

  const resolvedPath = fs.existsSync(filePath) ? filePath : fs.existsSync(fallbackPath) ? fallbackPath : null;

  if (!resolvedPath) {
    throw new Response("Not Found", { status: 404 });
  }

  const fileContent = fs.readFileSync(resolvedPath, "utf8");
  const { data, content } = matter(fileContent);

  const article: ArticleData = {
    slug,
    title: (data.title as string) || slug,
    category: (data.category as string) || "General",
    description: (data.description as string) || "",
    publishedAt: (data.publishedAt as string) || "",
    content,
  };

  return { article };
};

export default function ArticleDetail() {
  const { article } = useLoaderData<typeof loader>();

  return (
    <div className="min-h-screen bg-background text-foreground selection:bg-brand/30">
      {/* Header */}
      <header className="sticky top-0 z-50 border-b border-border/50 bg-background/80 backdrop-blur-md">
        <div className="container mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <Link to="/" className="flex items-center gap-2">
            <BrandLogo className="h-8 w-8" />
            <span className="text-lg font-bold tracking-tight text-brand uppercase">PokeDojo</span>
          </Link>
          <nav className="hidden md:flex items-center gap-6">
            <Link to="/glossary" className="text-sm font-medium text-content-subtle hover:text-brand transition-colors">Glossary</Link>
            <Link to="/articles" className="text-sm font-medium text-brand">Articles</Link>
            <Button variant="secondary" size="sm">Laboratory</Button>
          </nav>
        </div>
      </header>

      <main className="container mx-auto max-w-6xl px-6 py-12">
        {/* Back Link */}
        <Link
          to="/articles"
          className="mb-8 inline-flex items-center gap-2 text-sm font-medium text-brand hover:underline"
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

        {/* Article Content */}
        <article className="prose prose-invert max-w-none">
          <Markdown options={{ overrides: MDXComponents }}>
            {article.content}
          </Markdown>
        </article>

        {/* Bottom Navigation */}
        <div className="mt-16 border-t border-border/30 pt-8">
          <Link
            to="/articles"
            className="inline-flex items-center gap-2 text-sm font-medium text-brand hover:underline"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Articles
          </Link>
        </div>
      </main>
    </div>
  );
}
