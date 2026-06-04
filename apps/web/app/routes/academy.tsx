import fs from "fs";
import matter from "gray-matter";
import path from "path";
import { Link, useLoaderData } from "react-router";

import { RouteErrorBoundary } from "~/components/route-error-boundary";
import { requireFlag } from "~/lib/feature-flags.server";
import { buildMeta, SITE_URL } from "~/lib/meta";

export function ErrorBoundary() {
  return <RouteErrorBoundary backTo={{ href: "/", label: "Back to home" }} />;
}

export function meta() {
  return buildMeta({
    description: "Master the Pokémon TCG with comprehensive guides, archived and modernized from JustinBasil.com.",
    title: "Academy",
    url: `${SITE_URL}/academy`,
  });
}

export const loader = async ({ request }: { request: Request }) => {
  await requireFlag("academy", request);
  const academyDir = path.join(process.cwd(), "app/content/academy");
  
  if (!fs.existsSync(academyDir)) {
    return { pages: [] };
  }

  const files = fs.readdirSync(academyDir);

  const pages = files
    .filter((file) => file.endsWith(".md"))
    .map((file) => {
      const filePath = path.join(academyDir, file);
      const fileContent = fs.readFileSync(filePath, "utf8");
      const { data } = matter(fileContent);
      return {
        category: data.category || "General",
        slug: file.replace(".md", ""),
        title: data.title || file.replace(".md", ""),
      };
    });

  return { pages };
};

export default function Academy() {
  const { pages } = useLoaderData<typeof loader>();

  return (
    <div className="container mx-auto max-w-4xl p-8">
      <div className="mb-12">
        <h1 className="text-4xl font-bold mb-4">PokeDojo Academy</h1>
        <p className="text-gray-400 text-lg">
          Master the Pokémon TCG with our comprehensive guides, archived and modernized from JustinBasil.com.
        </p>
      </div>

      <div className="grid gap-4">
        {pages.map((page) => (
          <Link
            className="group block rounded-xl border bg-card p-6 shadow-sm transition-all hover:border-dojo-gold hover:shadow-md"
            key={page.slug}
            to={`/academy/${page.slug}`}
          >
            <div className="flex items-center justify-between">
              <div>
                <span className="text-xs font-bold uppercase text-dojo-gold tracking-widest mb-1 block">
                  {page.category}
                </span>
                <h2 className="text-2xl font-bold group-hover:text-dojo-gold">
                  {page.title}
                </h2>
              </div>
              <div className="text-gray-500 group-hover:text-dojo-gold transition-transform group-hover:translate-x-1">
                →
              </div>
            </div>
          </Link>
        ))}

        {pages.length === 0 && (
          <div className="py-20 text-center text-gray-500 border-2 border-dashed rounded-xl">
            No academy pages found.
          </div>
        )}
      </div>
    </div>
  );
}
