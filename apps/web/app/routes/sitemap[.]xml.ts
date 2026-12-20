import type { LoaderFunctionArgs } from "react-router";

import {
  type NewsletterEditionDoc,
  NewsletterQueries,
  NewsletterQueriesLive,
} from "@pokedojo/db";
import { isPublishedEdition } from "@pokedojo/logic";
import { Effect } from "effect";
import fs from "fs";
import path from "path";

import type { SitemapEntry } from "~/lib/sitemap";

import { SITE_URL } from "~/lib/meta";
import { runLoader } from "~/lib/run-effect";
import { buildSitemapXml } from "~/lib/sitemap";

export async function loader(_args: LoaderFunctionArgs) {
  const entries: SitemapEntry[] = [];

  // Static pages
  entries.push(
    { loc: `${SITE_URL}/`, priority: 1.0 },
    { loc: `${SITE_URL}/articles`, priority: 0.8 },
    { loc: `${SITE_URL}/academy`, priority: 0.8 },
    { loc: `${SITE_URL}/academy/glossary`, priority: 0.8 },
    { loc: `${SITE_URL}/dojo`, priority: 0.8 },
    { loc: `${SITE_URL}/gyms`, priority: 0.8 },
    { loc: `${SITE_URL}/newsletter`, priority: 0.7 },
    { loc: `${SITE_URL}/toolbelt`, priority: 0.6 },
    { loc: `${SITE_URL}/toolbelt/deck-check`, priority: 0.6 },
    { loc: `${SITE_URL}/toolbelt/deck-audit`, priority: 0.6 },
  );

  // Articles from filesystem
  const articlesDir = path.join(process.cwd(), "app/content/articles");
  if (fs.existsSync(articlesDir)) {
    const articleFiles = fs.readdirSync(articlesDir)
      .filter((file) => file.endsWith(".mdx") || file.endsWith(".md"));
    for (const file of articleFiles) {
      const slug = file.replace(/\.(mdx|md)$/, "");
      entries.push({ loc: `${SITE_URL}/articles/${slug}`, priority: 0.7 });
    }
  }

  // Academy guides from filesystem (nested: guides/{category}/{chapter}.mdx)
  const guidesDir = path.join(process.cwd(), "app/content/academy/guides");
  if (fs.existsSync(guidesDir)) {
    const categories = fs.readdirSync(guidesDir).filter((d) =>
      fs.statSync(path.join(guidesDir, d)).isDirectory(),
    );
    for (const category of categories) {
      entries.push({ loc: `${SITE_URL}/academy/${category}`, priority: 0.7 });
      const chapters = fs.readdirSync(path.join(guidesDir, category))
        .filter((file) => file.endsWith(".mdx") || file.endsWith(".md"));
      for (const file of chapters) {
        const slug = file.replace(/\.(mdx|md)$/, "");
        entries.push({ loc: `${SITE_URL}/academy/${category}/${slug}`, priority: 0.6 });
      }
    }
  }

  // Newsletter editions from Firestore — non-critical for sitemap coverage.
  // A transient Firestore failure here should return a partial sitemap (better
  // for SEO than a 500 to search crawlers) rather than crash the endpoint.
  // Documented exception to the silent-recovery ban.
  const newsletterProgram = Effect.gen(function* () {
    const queries = yield* NewsletterQueries;
    return yield* queries.listEditions();
  });
  const newsletterEditions = await runLoader(
    newsletterProgram.pipe(
      Effect.tapError((err) =>
        Effect.sync(() => {
          // eslint-disable-next-line no-console
          console.warn(`[sitemap] newsletter editions degraded to []: ${JSON.stringify(err)}`);
        }),
      ),
       
      Effect.catchAll(() => {
        const empty: readonly NewsletterEditionDoc[] = [];
        return Effect.succeed(empty);
      }),
      Effect.provide(NewsletterQueriesLive),
    ),
    { spanName: "loader.sitemap" },
  );
  for (const edition of newsletterEditions.filter(isPublishedEdition)) {
    entries.push({ loc: `${SITE_URL}/newsletter/${edition.id}`, priority: 0.6 });
  }

  const xml = buildSitemapXml(entries);

  return new Response(xml, {
    headers: {
      "Cache-Control": "public, max-age=3600, s-maxage=3600",
      "Content-Type": "application/xml",
    },
  });
}
