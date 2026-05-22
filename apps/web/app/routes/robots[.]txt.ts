import type { LoaderFunctionArgs } from "react-router";

export function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const isDev = url.hostname.startsWith("dev.");

  const content = isDev
    ? "User-agent: *\nDisallow: /"
    : "User-agent: *\nAllow: /\n\nSitemap: https://pokedojo.pro/sitemap.xml";

  return new Response(content, {
    headers: { "Content-Type": "text/plain" },
  });
}
