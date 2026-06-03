export const SITE_NAME = "PokeDojo";
export const SITE_URL = "https://pokedojo.pro";
export const DEFAULT_OG_IMAGE = `${SITE_URL}/images/og-default.png`;

export interface MetaInput {
  description: string;
  image?: string;
  noSuffix?: boolean;
  title: string;
  type?: "article" | "website";
  url: string;
}

export function buildMeta({ description, image, noSuffix, title, type = "article", url }: MetaInput) {
  const fullTitle = noSuffix ? title : `${title} | ${SITE_NAME}`;
  const ogImage = image ?? DEFAULT_OG_IMAGE;

  return [
    { title: fullTitle },
    { content: description, name: "description" },
    // Open Graph
    { content: fullTitle, property: "og:title" },
    { content: description, property: "og:description" },
    { content: url, property: "og:url" },
    { content: type, property: "og:type" },
    { content: SITE_NAME, property: "og:site_name" },
    { content: ogImage, property: "og:image" },
    // Twitter
    { content: "summary_large_image", name: "twitter:card" },
    { content: fullTitle, name: "twitter:title" },
    { content: description, name: "twitter:description" },
    { content: ogImage, name: "twitter:image" },
    // Canonical
    { href: url, rel: "canonical", tagName: "link" },
  ];
}
