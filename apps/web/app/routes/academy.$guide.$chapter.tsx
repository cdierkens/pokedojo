import { Callout, H1, H2, H3, H4, InlineCode, P } from "@pokedojo/ui";
import fs from "fs";
import { ArrowLeft, ArrowRight, BookOpen } from "lucide-react";
import Markdown from "markdown-to-jsx";
import path from "path";
import { type LoaderFunctionArgs } from "react-router";
import { data, Link, useLoaderData } from "react-router";

import { JsonLd } from "~/components/json-ld";
import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { requireFlag } from "~/lib/feature-flags.server";
import { parseGuideFile } from "~/lib/frontmatter";
import { buildMeta, SITE_URL } from "~/lib/meta";
import { articleJsonLd, breadcrumbJsonLd } from "~/lib/structured-data";

const MDXComponents = {
  blockquote: ({ children }: { children: React.ReactNode }) => (
    <Callout className="my-6" title="Key Concept" variant="info">
      {children}
    </Callout>
  ),
  code: InlineCode,
  h1: (props: Record<string, unknown>) => <H2 className="mt-8 mb-4" {...props} />,
  h2: (props: Record<string, unknown>) => <H3 className="mt-6 mb-2" {...props} />,
  h3: (props: Record<string, unknown>) => <H4 className="mt-4 mb-2" {...props} />,
  p: (props: Record<string, unknown>) => (
    <div className="leading-7 [&:not(:first-child)]:mt-6 text-content-secondary" {...props} />
  ),
};

interface ChapterData {
  chapter: number;
  content: string;
  description: string;
  guide: string;
  guideTitle: string;
  next: ChapterNav | null;
  prev: ChapterNav | null;
  slug: string;
  title: string;
}

interface ChapterNav {
  slug: string;
  title: string;
}

export const loader = async ({ params, request }: LoaderFunctionArgs) => {
  await requireFlag("academy", request);
  const { chapter: chapterSlug, guide } = params;

  if (!guide || !chapterSlug) {
    // eslint-disable-next-line no-restricted-syntax -- React Router requires throwing Response for route-level 404s
    throw new Response("Not Found", { status: 404 });
  }

  const guidesDir = path.join(process.cwd(), "app/content/academy/guides", guide);
  const filePath = path.join(guidesDir, `${chapterSlug}.mdx`);
  const fallbackPath = path.join(guidesDir, `${chapterSlug}.md`);

  const resolvedPath = fs.existsSync(filePath) ? filePath : fs.existsSync(fallbackPath) ? fallbackPath : null;

  if (!resolvedPath) {
    // eslint-disable-next-line no-restricted-syntax -- React Router requires throwing Response for route-level 404s
    throw new Response("Not Found", { status: 404 });
  }

  const { content, frontmatter } = parseGuideFile(resolvedPath);

  // Build prev/next navigation
  const allFiles = fs.readdirSync(guidesDir)
    .filter((f) => (f.endsWith(".mdx") || f.endsWith(".md")) && !f.startsWith("_"));

  const allChapters = allFiles
    .map((file) => {
      const fp = path.join(guidesDir, file);
      const { frontmatter: fm } = parseGuideFile(fp);
      return { chapter: fm.chapter, slug: file.replace(/\.(mdx|md)$/, ""), title: fm.title };
    })
    .sort((a, b) => a.chapter - b.chapter);

  const currentIndex = allChapters.findIndex((c) => c.slug === chapterSlug);
  const prev = currentIndex > 0 ? { slug: allChapters[currentIndex - 1].slug, title: allChapters[currentIndex - 1].title } : null;
  const next = currentIndex < allChapters.length - 1 ? { slug: allChapters[currentIndex + 1].slug, title: allChapters[currentIndex + 1].title } : null;

  const guideTitle = guide.charAt(0).toUpperCase() + guide.slice(1);

  const chapterData: ChapterData = {
    chapter: frontmatter.chapter,
    content,
    description: frontmatter.description,
    guide,
    guideTitle,
    next,
    prev,
    slug: chapterSlug,
    title: frontmatter.title,
  };

  return data(
    chapterData,
    { headers: { "Cache-Control": "public, max-age=3600, s-maxage=86400" } },
  );
};

export default function ChapterDetail() {
  const chapter = useLoaderData<typeof loader>();

  return (
    <div className="min-h-screen bg-background text-foreground selection:bg-brand/30">
      <JsonLd data={articleJsonLd({
        description: chapter.description,
        publishedAt: "",
        title: chapter.title,
        url: `${SITE_URL}/academy/${chapter.guide}/${chapter.slug}`,
      })} />
      <JsonLd data={breadcrumbJsonLd([
        { name: "Home", url: SITE_URL },
        { name: "Academy", url: `${SITE_URL}/academy` },
        { name: `${chapter.guideTitle} Guide`, url: `${SITE_URL}/academy/${chapter.guide}` },
        { name: chapter.title },
      ])} />
      <main className="container mx-auto max-w-4xl px-6 py-12">
        <Link
          className="mb-8 inline-flex items-center gap-2 text-sm font-medium text-brand hover:underline"
          to={`/academy/${chapter.guide}`}
        >
          <ArrowLeft className="h-4 w-4" />
          {chapter.guideTitle} Guide
        </Link>

        <div className="mb-12">
          <div className="mb-4 inline-flex items-center gap-2 rounded-full bg-surface-raised px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-content-subtle border border-border/50">
            <BookOpen className="h-3 w-3 text-brand" />
            Chapter {chapter.chapter}
          </div>
          <H1 className="max-w-4xl">{chapter.title}</H1>
          {chapter.description && (
            <P className="mt-4 max-w-3xl text-lg opacity-80">{chapter.description}</P>
          )}
        </div>

        <article className="prose prose-invert max-w-none">
          <Markdown options={{ overrides: MDXComponents }}>
            {chapter.content}
          </Markdown>
        </article>

        {/* Prev / Next Navigation */}
        <nav className="mt-16 flex items-center justify-between border-t border-border/30 pt-8">
          {chapter.prev ? (
            <Link
              className="flex items-center gap-2 text-sm font-medium text-brand hover:underline"
              to={`/academy/${chapter.guide}/${chapter.prev.slug}`}
            >
              <ArrowLeft className="h-4 w-4" />
              {chapter.prev.title}
            </Link>
          ) : <span />}
          {chapter.next ? (
            <Link
              className="flex items-center gap-2 text-sm font-medium text-brand hover:underline"
              to={`/academy/${chapter.guide}/${chapter.next.slug}`}
            >
              {chapter.next.title}
              <ArrowRight className="h-4 w-4" />
            </Link>
          ) : (
            <Link
              className="flex items-center gap-2 text-sm font-medium text-brand hover:underline"
              to={`/academy/${chapter.guide}`}
            >
              Back to Guide
              <ArrowRight className="h-4 w-4" />
            </Link>
          )}
        </nav>
      </main>
    </div>
  );
}

export function ErrorBoundary() {
  return <RouteErrorBoundary backTo={{ href: "/academy", label: "Back to Academy" }} />;
}

export function meta({ loaderData }: { loaderData: ChapterData | undefined }) {
  if (!loaderData) return [{ title: "Chapter Not Found | PokeDojo" }];
  return buildMeta({
    description: loaderData.description,
    title: `${loaderData.title} — ${loaderData.guideTitle} Guide`,
    url: `${SITE_URL}/academy/${loaderData.guide}/${loaderData.slug}`,
  });
}
