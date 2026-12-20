import { SITE_NAME, SITE_URL } from "./meta";

interface ArticleJsonLdInput {
  description: string;
  publishedAt: string;
  title: string;
  updatedAt?: string;
  url: string;
}

interface BreadcrumbItem {
  name: string;
  url?: string;
}

export function articleJsonLd({ description, publishedAt, title, updatedAt, url }: ArticleJsonLdInput) {
  return {
    "@context": "https://schema.org",
    "@type": "Article",
    author: {
      "@type": "Organization",
      name: SITE_NAME,
    },
    dateModified: updatedAt,
    datePublished: publishedAt,
    description,
    headline: title,
    mainEntityOfPage: url,
    publisher: {
      "@type": "Organization",
      logo: {
        "@type": "ImageObject",
        url: `${SITE_URL}/images/logo.png`,
      },
      name: SITE_NAME,
    },
  };
}

export function breadcrumbJsonLd(items: BreadcrumbItem[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      name: item.name,
      position: index + 1,
      ...(item.url ? { item: item.url } : {}),
    })),
  };
}

export function organizationJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    logo: {
      "@type": "ImageObject",
      url: `${SITE_URL}/images/logo.png`,
    },
    name: SITE_NAME,
    url: SITE_URL,
  };
}

export function webSiteJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    description:
      "Free Pokémon TCG deck tools, card search, guides, and strategy articles for competitive players.",
    name: SITE_NAME,
    url: SITE_URL,
  };
}
