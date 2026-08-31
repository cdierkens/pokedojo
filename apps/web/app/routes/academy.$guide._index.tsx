import { H1, H2, P } from "@pokedojo/ui";
import fs from "fs";
import { ArrowLeft, ArrowRight, BookOpen } from "lucide-react";
import path from "path";
import { type LoaderFunctionArgs } from "react-router";
import { data, Link, useLoaderData } from "react-router";

import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { requireFlag } from "~/lib/feature-flags.server";
import { parseGuideFile } from "~/lib/frontmatter";
import { buildMeta, SITE_URL } from "~/lib/meta";

const GUIDE_META: Record<string, { description: string; title: string }> = {
  build: {
    description: "How to construct a competitive deck — card roles, ratios, structure, and testing.",
    title: "Build",
  },
  learn: {
    description: "How to read and adapt to the metagame — meta literacy, matchups, and teching.",
    title: "Learn",
  },
  play: {
    description: "How to execute in matches — sequencing, prize mapping, and resource management.",
    title: "Play",
  },
};

interface ChapterMeta {
  chapter: number;
  description: string;
  slug: string;
  title: string;
}

export const loader = async ({ params, request }: LoaderFunctionArgs) => {
  await requireFlag("academy", request);
  const { guide } = params;

  if (!guide || !GUIDE_META[guide]) {
    // eslint-disable-next-line no-restricted-syntax -- React Router requires throwing Response for route-level 404s
    throw new Response("Not Found", { status: 404 });
  }

  const guideMeta = GUIDE_META[guide];
  const guidesDir = path.join(process.cwd(), "app/content/academy/guides", guide);

  if (!fs.existsSync(guidesDir)) {
    return data(
      { chapters: [], guide: guideMeta, guideSlug: guide },
      { headers: { "Cache-Control": "public, max-age=3600, s-maxage=86400" } },
    );
  }

  const chapters: ChapterMeta[] = fs.readdirSync(guidesDir)
    .filter((file) => (file.endsWith(".mdx") || file.endsWith(".md")) && !file.startsWith("_"))
    .map((file) => {
      const filePath = path.join(guidesDir, file);
      const { frontmatter } = parseGuideFile(filePath);
      const slug = file.replace(/\.(mdx|md)$/, "");
      return {
        chapter: frontmatter.chapter,
        description: frontmatter.description,
        slug,
        title: frontmatter.title,
      };
    })
    .sort((a, b) => a.chapter - b.chapter);

  return data(
    { chapters, guide: guideMeta, guideSlug: guide },
    { headers: { "Cache-Control": "public, max-age=3600, s-maxage=86400" } },
  );
};

export function ErrorBoundary() {
  return <RouteErrorBoundary backTo={{ href: "/academy", label: "Back to Academy" }} />;
}

export default function GuideIndex() {
  const { chapters, guide, guideSlug } = useLoaderData<typeof loader>();

  return (
    <div className="min-h-screen bg-background text-foreground selection:bg-brand/30">
      <main className="container mx-auto max-w-6xl px-6 py-12">
        <Link
          className="mb-8 inline-flex items-center gap-2 text-sm font-medium text-brand hover:underline"
          to="/academy"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Academy
        </Link>

        <div className="mb-12">
          <div className="mb-4 inline-flex items-center gap-2 rounded-full bg-surface-raised px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-content-subtle border border-border/50">
            <BookOpen className="h-3 w-3 text-brand" />
            Guide
          </div>
          <H1 className="max-w-3xl">{guide.title}</H1>
          <P className="mt-4 max-w-2xl text-lg opacity-80">{guide.description}</P>
        </div>

        {chapters.length > 0 ? (
          <ol className="space-y-4">
            {chapters.map((chapter) => (
              <li key={chapter.slug}>
                <Link
                  className="group flex items-center gap-6 rounded-xl border border-border/50 bg-surface-raised p-6 transition-all hover:border-brand/50 hover:shadow-lg hover:shadow-brand/5"
                  to={`/academy/${guideSlug}/${chapter.slug}`}
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface-sunken text-sm font-bold text-content-subtle border border-border/50">
                    {chapter.chapter}
                  </span>
                  <div className="flex-grow">
                    <H2 className="border-none pb-0 text-lg group-hover:text-brand transition-colors">
                      {chapter.title}
                    </H2>
                    {chapter.description && (
                      <P className="mt-1 text-sm opacity-70">{chapter.description}</P>
                    )}
                  </div>
                  <ArrowRight className="h-5 w-5 shrink-0 text-content-subtle transition-transform group-hover:translate-x-1 group-hover:text-brand" />
                </Link>
              </li>
            ))}
          </ol>
        ) : (
          <div className="flex flex-col items-center justify-center py-20 text-center border-2 border-dashed border-border/50 rounded-2xl bg-surface-subdued">
            <BookOpen className="mb-4 h-12 w-12 text-content-subtle opacity-20" />
            <H2 className="mb-2">Coming Soon</H2>
            <P>Chapters for the {guide.title} guide are in progress.</P>
          </div>
        )}
      </main>
    </div>
  );
}

export function meta({ loaderData }: { loaderData: undefined | { guide: { title: string } } }) {
  if (!loaderData?.guide) return [{ title: "Guide Not Found | PokeDojo" }];
  return buildMeta({
    description: `${loaderData.guide.title} guide — PokeDojo Academy`,
    title: `${loaderData.guide.title} Guide`,
    url: `${SITE_URL}/academy`,
  });
}
