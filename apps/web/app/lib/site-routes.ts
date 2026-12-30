import type { FeatureFlag } from "./feature-flags.server";

export interface SiteRouteDefinition {
  flag?: FeatureFlag;
  llms?: SiteRouteLlmsMetadata;
  path: string;
  sitemapPriority?: number;
}

export interface SiteRouteLlmsMetadata {
  description: string;
  label: string;
  section: SiteRouteSection;
}

export type SiteRouteSection = "content" | "tools" | "training";

export const LLMS_SECTIONS: readonly { heading: string; section: SiteRouteSection }[] = [
  { heading: "Content Sections", section: "content" },
  { heading: "Training (The Lab)", section: "training" },
  { heading: "Tools", section: "tools" },
];

export const SITE_ROUTES: readonly SiteRouteDefinition[] = [
  { path: "/", sitemapPriority: 1.0 },
  {
    llms: {
      description: "Strategy guides, meta analysis, and competitive Pokémon TCG content",
      label: "Articles",
      section: "content",
    },
    path: "/articles",
    sitemapPriority: 0.8,
  },
  {
    flag: "academy",
    llms: {
      description: "Structured guides for learning competitive play, deckbuilding, and meta analysis",
      label: "Academy",
      section: "content",
    },
    path: "/academy",
    sitemapPriority: 0.8,
  },
  {
    flag: "academy",
    llms: {
      description: "Comprehensive Pokémon TCG terminology reference",
      label: "Glossary",
      section: "content",
    },
    path: "/academy/glossary",
    sitemapPriority: 0.8,
  },
  {
    llms: {
      description: "Weekly competitive meta updates and strategy tips",
      label: "Newsletter",
      section: "content",
    },
    path: "/newsletter",
    sitemapPriority: 0.7,
  },
  {
    llms: {
      description: "Notable user-facing updates to PokeDojo",
      label: "Release notes",
      section: "content",
    },
    path: "/release-notes",
    sitemapPriority: 0.5,
  },
  {
    flag: "dojo",
    llms: {
      description: "Belt-based progression system with katas for structured training",
      label: "Dojo",
      section: "training",
    },
    path: "/dojo",
    sitemapPriority: 0.8,
  },
  {
    flag: "dojo",
    llms: {
      description: "Interactive decision-point scenarios from real tournament situations",
      label: "Gyms",
      section: "training",
    },
    path: "/gyms",
    sitemapPriority: 0.8,
  },
  {
    llms: {
      description: "Deck analysis and validation tools",
      label: "Toolbelt",
      section: "tools",
    },
    path: "/toolbelt",
    sitemapPriority: 0.6,
  },
  {
    llms: {
      description: "Validate deck legality and format compliance",
      label: "Deck Check",
      section: "tools",
    },
    path: "/toolbelt/deck-check",
    sitemapPriority: 0.6,
  },
  {
    flag: "card-search",
    llms: {
      description: "Search the Standard card pool by function: find healers, energy accelerators, disruption, and more",
      label: "Card Search",
      section: "tools",
    },
    path: "/toolbelt/card-search",
    sitemapPriority: 0.6,
  },
  {
    llms: {
      description: "Save decks and review pasted PTCG Live game logs turn by turn",
      label: "Deck Workshop",
      section: "tools",
    },
    path: "/toolbelt/workshop",
    sitemapPriority: 0.6,
  },
  {
    flag: "deck-radar",
    llms: {
      description: "Analyze deck composition and strategy",
      label: "Deck Audit",
      section: "tools",
    },
    path: "/toolbelt/deck-audit",
    sitemapPriority: 0.6,
  },
];

export async function enabledSiteRoutes(
  request: Request,
  isEnabledFlag: (flag: FeatureFlag, request?: Request) => Promise<boolean>,
): Promise<SiteRouteDefinition[]> {
  const enabled: SiteRouteDefinition[] = [];
  for (const route of SITE_ROUTES) {
    if (route.flag === undefined || await isEnabledFlag(route.flag, request)) {
      enabled.push(route);
    }
  }
  return enabled;
}
