export interface SitemapEntry {
  changefreq?: "always" | "daily" | "hourly" | "monthly" | "never" | "weekly" | "yearly";
  lastmod?: string;
  loc: string;
  priority?: number;
}

export interface SitemapHandle {
  getSitemapEntries: (request: Request) => null | Promise<null | SitemapEntry[]> | SitemapEntry[];
}

export function buildSitemapXml(entries: SitemapEntry[]): string {
  const urls = entries.map((entry) => {
    let url = `  <url>\n    <loc>${escapeXml(entry.loc)}</loc>`;
    if (entry.lastmod) {
      url += `\n    <lastmod>${escapeXml(entry.lastmod)}</lastmod>`;
    }
    if (entry.changefreq) {
      url += `\n    <changefreq>${entry.changefreq}</changefreq>`;
    }
    if (entry.priority !== undefined) {
      url += `\n    <priority>${entry.priority.toFixed(1)}</priority>`;
    }
    url += "\n  </url>";
    return url;
  });

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls,
    "</urlset>",
  ].join("\n");
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}
