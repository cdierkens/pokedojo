import { SITE_NAME, SITE_URL } from "./meta";

export interface RssItem {
  description: string;
  link: string;
  pubDate: string;
  title: string;
}

export function buildRssFeed(items: RssItem[]): string {
  const validItems = items.filter((item) => {
    const d = new Date(item.pubDate);
    return !isNaN(d.getTime());
  });

  const itemsXml = validItems.map((item) => `    <item>
      <title>${escapeXml(item.title)}</title>
      <link>${escapeXml(item.link)}</link>
      <description>${escapeXml(item.description)}</description>
      <pubDate>${new Date(item.pubDate).toUTCString()}</pubDate>
      <guid>${escapeXml(item.link)}</guid>
    </item>`).join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${SITE_NAME}</title>
    <link>${SITE_URL}</link>
    <description>Pokémon TCG training, strategy guides, and competitive resources.</description>
    <language>en</language>
    <atom:link href="${SITE_URL}/feed.xml" rel="self" type="application/rss+xml"/>
${itemsXml}
  </channel>
</rss>`;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
