import fs from "fs";
import matter from "gray-matter";
import path from "path";
import ReactMarkdown from "react-markdown";
import { type LoaderFunctionArgs } from "react-router";
import { Link, useLoaderData } from "react-router";
import remarkGfm from "remark-gfm";

import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { requireFlag } from "~/lib/feature-flags.server";
import { buildMeta, SITE_URL } from "~/lib/meta";

export function ErrorBoundary() {
  return <RouteErrorBoundary backTo={{ href: "/academy", label: "Back to Academy" }} />;
}

export function meta({ data }: { data: undefined | { title: string } }) {
  if (!data) return [{ title: "Academy | PokeDojo" }];
  return buildMeta({
    description: `${data.title} — PokéDojo Academy guide for competitive Pokémon TCG players.`,
    title: data.title,
    url: `${SITE_URL}/academy/${data.title.toLowerCase().replace(/\s+/g, "-")}`,
  });
}

export const loader = async ({ params, request }: LoaderFunctionArgs) => {
  await requireFlag("academy", request);
  const { slug } = params;
  const filePath = path.join(process.cwd(), "app/content/academy", `${slug}.md`);

  if (!fs.existsSync(filePath)) {
    return Promise.reject(new Response("Page not found", { status: 404 }));
  }

  const fileContent = fs.readFileSync(filePath, "utf8");
  const { content, data } = matter(fileContent);

  return {
    content,
    frontmatter: data,
    title: data.title || slug,
  };
};

export default function AcademyPage() {
  const { content, title } = useLoaderData<typeof loader>();

  return (
    <div className="container mx-auto max-w-4xl p-8">
      <div className="mb-12">
        <Link
          className="text-dojo-gold hover:underline flex items-center gap-2 mb-8 group w-fit"
          to="/academy"
        >
          <span className="transition-transform group-hover:-translate-x-1">←</span> 
          Back to Academy
        </Link>
        <h1 className="text-5xl font-extrabold tracking-tight">{title}</h1>
        <div className="h-1 w-20 bg-dojo-gold mt-6 rounded-full"></div>
      </div>

      <div className="prose prose-invert prose-dojo max-w-none 
        prose-headings:font-bold prose-headings:tracking-tight 
        prose-h2:text-3xl prose-h2:border-b prose-h2:border-white/10 prose-h2:pb-2 prose-h2:mt-12
        prose-h3:text-2xl prose-h3:mt-8
        prose-p:text-gray-300 prose-p:leading-relaxed
        prose-a:text-dojo-gold prose-a:no-underline hover:prose-a:underline
        prose-strong:text-white prose-strong:font-bold
        prose-img:rounded-xl prose-img:shadow-lg prose-img:mx-auto
        prose-li:text-gray-300
        prose-hr:border-white/10">
        <ReactMarkdown remarkPlugins={[remarkGfm]}>
          {content}
        </ReactMarkdown>
      </div>
      
      <div className="mt-20 pt-8 border-t border-white/10 flex justify-between items-center text-gray-500 text-sm">
        <p>Source: JustinBasil.com</p>
        <Link className="hover:text-dojo-gold transition-colors" to="/academy">
          Return to Academy Index
        </Link>
      </div>
    </div>
  );
}
