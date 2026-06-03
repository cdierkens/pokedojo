export const SITE_NAME = "PokeDojo";
export const SITE_URL = "https://pokedojo.pro";
export const DEFAULT_OG_IMAGE = `${SITE_URL}/images/og-default.png`;

export interface MetaInput {
  title: string;
  description: string;
  url: string;
  image?: string;
  type?: "website" | "article";
  noSuffix?: boolean;
}

export function buildMeta({ title, description, url, image, type = "article", noSuffix }: MetaInput) {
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
