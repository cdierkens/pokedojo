export function siteLinks() {
  return [
    { href: "/feed.xml", rel: "alternate", title: "PokeDojo RSS", type: "application/rss+xml" },
    { href: "/favicon.svg", rel: "icon", type: "image/svg+xml" },
    { href: "/favicon-32x32.png", rel: "icon", sizes: "32x32", type: "image/png" },
    { href: "/favicon-16x16.png", rel: "icon", sizes: "16x16", type: "image/png" },
    { href: "/favicon.ico", rel: "icon" },
    { href: "/apple-touch-icon.png", rel: "apple-touch-icon", sizes: "180x180" },
    { href: "/site.webmanifest", rel: "manifest" },
  ];
}
