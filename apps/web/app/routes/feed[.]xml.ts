import type { LoaderFunctionArgs } from "react-router";

import fs from "fs";
import path from "path";

import { parseArticleFile } from "~/lib/frontmatter";
import { SITE_URL } from "~/lib/meta";
import { buildRssFeed, type RssItem } from "~/lib/rss";

export async function loader(_args: LoaderFunctionArgs) {
  const articlesDir = path.join(process.cwd(), "app/content/articles");

  const items: RssItem[] = [];

  if (fs.existsSync(articlesDir)) {
    const articles = fs.readdirSync(articlesDir)
      .filter((file) => file.endsWith(".mdx") || file.endsWith(".md"))
      .map((file) => {
        const filePath = path.join(articlesDir, file);
        const { frontmatter } = parseArticleFile(filePath);
        const slug = file.replace(/\.(mdx|md)$/, "");
        return {
          description: frontmatter.description,
          link: `${SITE_URL}/articles/${slug}`,
          pubDate: frontmatter.publishedAt,
          title: frontmatter.title || slug,
        };
      })
      .filter((a) => a.pubDate)
      .sort((a, b) => b.pubDate.localeCompare(a.pubDate));

    items.push(...articles);
  }

  const xml = buildRssFeed(items);

  return new Response(xml, {
    headers: {
      "Cache-Control": "public, max-age=3600, s-maxage=3600",
      "Content-Type": "application/rss+xml",
    },
  });
}
