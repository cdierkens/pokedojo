/**
 * llms.txt — Machine-readable site overview following llmstxt.org spec.
 * Helps AI systems understand PokeDojo's content structure and purpose.
 *
 * UPDATE THIS when adding/removing major content sections (nav-level changes).
 * Individual pages are auto-discovered via sitemap.xml — this is the curated overview layer.
 */
import type { LoaderFunctionArgs } from "react-router";

import { isEnabled } from "~/lib/feature-flags.server";
import { SITE_URL } from "~/lib/meta";
import { enabledSiteRoutes, LLMS_SECTIONS } from "~/lib/site-routes";

export async function loader({ request }: LoaderFunctionArgs) {
  const routes = await enabledSiteRoutes(request, isEnabled);
  const llmsRoutes = routes.flatMap((route) =>
    route.llms === undefined ? [] : [{ ...route.llms, path: route.path }],
  );

  const lines = [
    "# PokeDojo",
    "",
    "> Pokémon TCG training platform for competitive players. Strategy guides, glossary, deck analysis, and interactive training scenarios.",
    "",
  ];

  for (const { heading, section } of LLMS_SECTIONS) {
    const items = llmsRoutes.filter((route) => route.section === section);
    if (items.length === 0) continue;

    lines.push(`## ${heading}`, "");
    for (const item of items) {
      lines.push(`- [${item.label}](${SITE_URL}${item.path}): ${item.description}`);
    }
    lines.push("");
  }

  lines.push(
    "## Resources",
    "",
    `- [Sitemap](${SITE_URL}/sitemap.xml): Full URL listing`,
    `- [RSS Feed](${SITE_URL}/feed.xml): Latest articles feed`,
    "",
    "## About",
    "",
    "PokeDojo helps Pokémon TCG players improve through structured training content. Our focus areas:",
    "- Competitive deck strategy and matchup analysis",
    "- Turn-by-turn decision training from real tournament games",
    "- Meta-game analysis and tier lists",
    "- Terminology and rules clarification for newer players",
  );

  return new Response(`${lines.join("\n")}\n`, {
    headers: {
      "Cache-Control": "public, max-age=86400",
      "Content-Type": "text/plain; charset=utf-8",
    },
  });
}
