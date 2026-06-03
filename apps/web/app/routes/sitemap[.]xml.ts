import type { LoaderFunctionArgs } from "react-router";

import {
  GlossaryQueries,
  GlossaryQueriesLive,
  NewsletterQueries,
  NewsletterQueriesLive,
} from "@pokedojo/db";
import { Effect, Exit } from "effect";
import fs from "fs";
import path from "path";

import { SITE_URL } from "~/lib/meta";
import { buildSitemapXml, type SitemapEntry } from "~/lib/sitemap";

export async function loader(_args: LoaderFunctionArgs) {
  const entries: SitemapEntry[] = [];

  // Static pages
  entries.push(
    { loc: `${SITE_URL}/`, priority: 1.0 },
    { loc: `${SITE_URL}/articles`, priority: 0.8 },
    { loc: `${SITE_URL}/glossary`, priority: 0.8 },
    { loc: `${SITE_URL}/newsletter`, priority: 0.7 },
    { loc: `${SITE_URL}/toolbelt`, priority: 0.6 },
    { loc: `${SITE_URL}/toolbelt/deck-check`, priority: 0.6 },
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

  // Academy from filesystem
  const academyDir = path.join(process.cwd(), "app/content/academy");
  if (fs.existsSync(academyDir)) {
    const academyFiles = fs.readdirSync(academyDir)
      .filter((file) => file.endsWith(".md") || file.endsWith(".mdx"));
    for (const file of academyFiles) {
      const slug = file.replace(/\.(mdx|md)$/, "");
      entries.push({ loc: `${SITE_URL}/academy/${slug}`, priority: 0.6 });
    }
  }

  // Glossary terms from Firestore
  const glossaryProgram = Effect.gen(function* () {
    const glossary = yield* GlossaryQueries;
    return yield* glossary.list({ minConfidence: "draft" });
  });
  const glossaryExit = await Effect.runPromiseExit(
    glossaryProgram.pipe(Effect.provide(GlossaryQueriesLive)),
  );
  if (Exit.isSuccess(glossaryExit)) {
    // Glossary is a single page with anchors, no per-term URLs needed
    // but we could add them if we create individual term pages later
  }

  // Newsletter editions from Firestore
  const newsletterProgram = Effect.gen(function* () {
    const queries = yield* NewsletterQueries;
    return yield* queries.listEditions();
  });
  const newsletterExit = await Effect.runPromiseExit(
    newsletterProgram.pipe(Effect.provide(NewsletterQueriesLive)),
  );
  if (Exit.isSuccess(newsletterExit)) {
    for (const edition of newsletterExit.value) {
      entries.push({ loc: `${SITE_URL}/newsletter/${edition.id}`, priority: 0.6 });
    }
  }

  const xml = buildSitemapXml(entries);

  return new Response(xml, {
    headers: {
      "Cache-Control": "public, max-age=3600, s-maxage=3600",
      "Content-Type": "application/xml",
    },
  });
}
