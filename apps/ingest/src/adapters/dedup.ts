/**
 * Deduplication utility for newsletter items.
 * Uses URL as the primary key — items with the same canonical URL are merged.
 */
import type { EnrichedNewsletterItem } from "./newsletter-item.js";

/**
 * Deduplicate newsletter items by canonical URL.
 * When duplicates are found, keeps the one with the longest summary
 * (most informative).
 */
export function deduplicateItems(items: EnrichedNewsletterItem[]): EnrichedNewsletterItem[] {
  const seen = new Map<string, EnrichedNewsletterItem>();

  for (const item of items) {
    const key = normalizeUrl(item.url);
    const existing = seen.get(key);

    if (!existing || item.summary.length > existing.summary.length) {
      seen.set(key, item);
    }
  }

  return [...seen.values()];
}

/**
 * Normalize a URL for dedup comparison — strips trailing slashes,
 * lowercases the hostname, removes common tracking params.
 */
function normalizeUrl(url: string): string {
  if (!URL.canParse(url)) {
    return url.toLowerCase().replace(/\/+$/, "");
  }

  const u = new URL(url);
  u.hostname = u.hostname.toLowerCase();
  // Remove common tracking params
  u.searchParams.delete("utm_source");
  u.searchParams.delete("utm_medium");
  u.searchParams.delete("utm_campaign");
  u.searchParams.delete("ref");
  // Strip trailing slash
  u.pathname = u.pathname.replace(/\/+$/, "");
  return u.toString();
}
