/**
 * Generic RSS feed parser — turns feed XML into normalized items.
 * Handles both Substack-style feeds (content:encoded full bodies) and
 * podcast feeds (description show notes + enclosure URL).
 */
import * as cheerio from "cheerio";

export interface RssItem {
  readonly author: null | string;
  readonly contentHtml: null | string;
  readonly enclosureUrl: null | string;
  readonly guid: null | string;
  readonly link: string;
  readonly publishedAt: null | string;
  readonly title: string;
}

export function parseRssFeed(xml: string): readonly RssItem[] {
  const $ = cheerio.load(xml, { xmlMode: true });
  const items: RssItem[] = [];
  const seen = new Set<string>();

  $("item").each((_, el) => {
    const $item = $(el);
    const title = $item.find("title").first().text().trim();
    const link = $item.find("link").first().text().trim();
    if (!title || !link) return;

    const guid = $item.find("guid").first().text().trim() || null;
    const id = guid ?? link;
    if (seen.has(id)) return;
    seen.add(id);

    const pubDateRaw = $item.find("pubDate").first().text().trim();
    const author = $item.find("dc\\:creator, author").first().text().trim() || null;
    const contentHtml =
      $item.find("content\\:encoded").first().text() ||
      $item.find("description").first().text() ||
      null;
    const enclosureUrl = $item.find("enclosure").attr("url") || null;

    items.push({
      author,
      contentHtml,
      enclosureUrl,
      guid,
      link,
      publishedAt: parsePubDate(pubDateRaw),
      title,
    });
  });

  return items;
}

function parsePubDate(raw: string): null | string {
  if (!raw) return null;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
