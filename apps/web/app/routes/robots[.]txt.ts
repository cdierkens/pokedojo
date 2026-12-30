import type { LoaderFunctionArgs } from "react-router";

import { isDevContext } from "~/lib/feature-flags.server";

export function loader({ request }: LoaderFunctionArgs) {
  const isDev = isDevContext(request);

  if (isDev) {
    return new Response("User-agent: *\nDisallow: /", {
      headers: { "Content-Type": "text/plain" },
    });
  }

  const content = `# PokeDojo robots.txt
# Strategy: Allow AI search agents (surface content in AI answers),
# block training scrapers (harvest for model training, not search).

# === Default: allow all crawlers ===
User-agent: *
Allow: /

# === AI Search Agents (ALLOWED) ===
# These surface our content in AI-powered search results.
User-agent: OAI-SearchBot
Allow: /

User-agent: PerplexityBot
Allow: /

User-agent: Claude-User
Allow: /

User-agent: DuckAssistBot
Allow: /

User-agent: BraveBot
Allow: /

User-agent: YouBot
Allow: /

# === Training Scrapers (BLOCKED) ===
# These harvest content for model training, not search surfacing.
User-agent: GPTBot
Disallow: /

User-agent: Google-Extended
Disallow: /

User-agent: Applebot-Extended
Disallow: /

User-agent: CCBot
Disallow: /

User-agent: Bytespider
Disallow: /

User-agent: Amazonbot
Disallow: /

User-agent: ChatGLM-Spider
Disallow: /

# === Sitemap ===
Sitemap: https://pokedojo.pro/sitemap.xml
`;

  return new Response(content, {
    headers: { "Content-Type": "text/plain" },
  });
}
