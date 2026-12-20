---
title: Site identity assets and favicons
status: shipped
date: 2026-12-20
---

# Site identity assets and favicons

## Problem

PokeDojo ships no favicon, app icon, web manifest, or brand image files. `apps/web/public/` contains only `sw.js`, and the repo has no `.ico`, `.png`, or `.svg` assets. `apps/web/app/root.tsx` returns only the RSS alternate from `links()` and `<head>` has no icon, apple-touch, manifest, or `theme-color` tags. A browser's automatic request for `/favicon.ico` falls through Express static and returns 404, so tabs show a blank default icon.

Two production URLs that the code already emits are also missing. `apps/web/app/lib/meta.ts` sets `DEFAULT_OG_IMAGE` to `https://pokedojo.pro/images/og-default.png` for `og:image` and `twitter:image`, and `apps/web/app/lib/structured-data.ts` points Organization and Article publisher `logo` at `https://pokedojo.pro/images/logo.png`. Neither file exists in `apps/web/public/` or in `build/client/`, so every social share preview references a broken image and the JSON-LD logo URLs 404. `agent-patterns/react-router-routes.md` documents the `rel="icon"` convention, but the root route never added it.

The only existing brand mark is `packages/ui/src/components/BrandLogo.tsx`, which renders a Lucide `Trophy` icon next to the PokeDojo wordmark in `text-brand`. The palette comes from `packages/ui/src/globals.css`: brand yellow `#FFCB05`, brand foreground navy `#001228`, accent dark gold `#C7A008`. There is no standalone logo artwork to reuse.

## Goals and success signals

- Browser tabs on every route show the PokeDojo trophy mark instead of a blank default icon.
- iOS and Android home-screen shortcuts use the PokeDojo mark with the site's dark navy theme colors.
- Social shares and JSON-LD references resolve to real PNG files with the expected dimensions and branding.
- One source glyph SVG, one OG template SVG, and one dev-only generator regenerate every asset after a brand change.
- `pnpm --filter web build` copies all identity assets into `build/client/`, production Express serves them with correct content types, and automated checks catch any referenced asset that stops existing.

## Users and use cases

- **Visitor:** recognizes PokeDojo in a browser tab or bookmarks bar and sees correct icons when pinning or adding the site to a home screen.
- **Social or search visitor:** sees the PokeDojo OG card and logo when a page is shared or indexed.
- **Maintainer:** changes the mark once in the source glyph SVG and OG template and regenerates all raster and ICO outputs with one command.

## Requirements

1. `apps/web/brand/trophy.svg` is the committed source artwork: the Lucide `Trophy` vector glyph from the installed `lucide-react` package in `#001228` on a transparent background with a 24x24 viewBox matching the `Trophy` icon used by `BrandLogo`.
2. `apps/web/brand/og-card.template.svg` is a committed 1200x630 OG template with an `{{ICON}}` placeholder and fixed layout: `#001228` background, a 180x180 trophy tile at (96, 225), the wordmark `PokeDojo` in bold 112px `Inter, Arial, Helvetica, sans-serif` with fill `#FFCB05` at x=320 baseline y=312, and the tagline `Master Every Matchup.` in regular 40px `Inter, Arial, Helvetica, sans-serif` with fill `#FFFFFF` at x=320 baseline y=376, with no other copy.
3. `apps/web/public/favicon.ico` is a valid ICO containing 16x16 and 32x32 rounded yellow tile images with the navy trophy glyph centered in a 320x320 box on a 512 canvas and transparent pixels outside the rounded tile corners.
4. `apps/web/public/favicon-16x16.png` and `apps/web/public/favicon-32x32.png` are valid rounded-tile PNGs at exactly 16x16 and 32x32 pixels.
5. `apps/web/public/favicon.svg` is a valid SVG rounded yellow tile with the navy trophy glyph, generated from `trophy.svg` and served as the vector favicon.
6. `apps/web/public/apple-touch-icon.png` is a valid 180x180 PNG with an opaque full-bleed `#FFCB05` background, the navy glyph centered in a 320x320 box on the 512 design grid, and fully opaque corner pixels.
7. `apps/web/public/icon-192.png` and `apps/web/public/icon-512.png` are valid opaque full-bleed PNGs at 192x192 and 512x512 pixels with the glyph centered in a 320x320 box on the 512 design grid.
8. `apps/web/public/icon-maskable-512.png` is a valid opaque full-bleed 512x512 PNG with the glyph centered in a 240x240 box and every non-`#FFCB05` pixel inside the circle centered at (256, 256) with radius 204.8 pixels.
9. `apps/web/public/site.webmanifest` is valid JSON with `name` and `short_name` set to `PokeDojo`, icons for `/icon-192.png` (192, `purpose: "any"`), `/icon-512.png` (512, `purpose: "any"`), and `/icon-maskable-512.png` (512, `purpose: "maskable"`), `theme_color` and `background_color` set to `#001228`, and no `display`, `start_url`, or `scope` fields.
10. `apps/web/public/images/og-default.png` is a valid 1200x630 PNG rendered from `og-card.template.svg` with `trophy.svg` injected into the tile, showing the navy background, yellow trophy tile, `PokeDojo` wordmark, and `Master Every Matchup.` tagline as its only copy.
11. `apps/web/public/images/logo.png` is a valid 512x512 opaque full-bleed PNG generated from the same tile artwork as `icon-512.png` so the existing structured-data URL resolves.
12. `apps/web/app/root.tsx` `links()` declares the SVG icon, 32x32 PNG icon, 16x16 PNG icon, `favicon.ico` fallback, 180x180 `apple-touch-icon`, and `/site.webmanifest` manifest link, while keeping the existing `/feed.xml` RSS alternate.
13. `apps/web/app/root.tsx` `Layout` head includes `<meta name="theme-color" content="#001228" />`.
14. `apps/web/app/lib/meta.ts` keeps `DEFAULT_OG_IMAGE` at `https://pokedojo.pro/images/og-default.png` and `apps/web/app/lib/structured-data.ts` keeps the logo URL at `https://pokedojo.pro/images/logo.png`.
15. `apps/web/scripts/generate-brand-assets.mts` regenerates every derived asset in `apps/web/public/` (`favicon.ico`, the three favicon PNG/SVG files, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `site.webmanifest`, `images/og-default.png`, and `images/logo.png`) from `apps/web/brand/trophy.svg` and `apps/web/brand/og-card.template.svg` without hand-editing binary files.
16. `apps/web/scripts/**/*.mts` is included in `apps/web/tsconfig.json`, so the generator is typechecked by `pnpm typecheck` and parsed by ESLint's project service; the generator follows repository lint rules using Effect for async and error handling with explicit typed errors and avoids `try`, `throw`, `new Promise`, `Promise.all`, and `console`.
17. The generator runs via a `brand:generate` script in `apps/web/package.json` using only existing dependencies, documents `pnpm --filter web exec playwright install chromium` as its browser prerequisite, and fails with a clear actionable message when Chromium cannot launch.
18. `brand:generate` and the Chromium browser are not required by `pnpm build`, `pnpm test`, or CI; generated binaries are committed.
19. Files in `apps/web/public/` are copied into `build/client/` by the web build and served from the existing Express static middleware in `server.js` with no server code change.
20. A web unit test in `apps/web/app/lib/site-assets.test.ts` verifies every icon, manifest, OG image, and JSON-LD logo path referenced by `links()`, `site.webmanifest`, `meta.ts`, and `structured-data.ts` exists in `apps/web/public/`; validates PNG signatures and dimensions, ICO header and contained sizes, and manifest JSON icon paths; and decodes PNG pixels using Node built-ins with no new dependencies to assert opaque `#FFCB05` corners for apple-touch and manifest icons, maskable glyph pixels inside the defined safe circle, and `#001228` background plus `#FFCB05` tile and non-background text pixels in the wordmark and tagline regions of `og-default.png`.
21. A manual visual review of `images/og-default.png` and each icon verifies the wordmark and tagline spelling, glyph rendering, contrast, and no clipped artwork, with the observed result recorded in the PR verification section.
22. `apps/web/tests/e2e/brand.spec.ts` is extended with identity assertions without changing its existing landing-page copy, link, tab-order, or focus-ring test; the added assertions check the rendered head tags and fetch each asset URL from the dev server expecting 200 with a non-HTML content type (`image/*` for images, JSON for the manifest).
23. A production smoke verification after `pnpm --filter web build` confirms `apps/web/build/client/` contains every listed asset and that starting `node server.js` on an ephemeral port returns 200 with the expected content type (`image/png`, `image/svg+xml`, `image/x-icon` or `image/vnd.microsoft.icon`, `application/manifest+json`, and non-HTML JSON for the manifest) for every listed URL.
24. Existing `apps/web/app/lib/meta.test.ts` and `apps/web/app/lib/structured-data.test.ts` continue to pass unchanged; the existing og-default assertion stays, and the logo path resolution is covered by requirement 20's unit test.

## Acceptance criteria

- [ ] `apps/web/brand/trophy.svg` and `apps/web/brand/og-card.template.svg` exist with the specified glyph, layout, typography, and copy.
- [ ] `apps/web/public/` contains `favicon.ico`, `favicon-16x16.png`, `favicon-32x32.png`, `favicon.svg`, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `site.webmanifest`, `images/og-default.png`, and `images/logo.png`.
- [ ] `favicon.ico` has a valid ICO header and contains 16x16 and 32x32 entries; favicon PNGs and `apple-touch-icon.png` match their named dimensions and rounded or opaque backgrounds as specified.
- [ ] The 16, 32, 180, 192, 512, and 1200x630 PNGs have valid PNG headers and exact pixel dimensions matching their names and requirements.
- [ ] `apple-touch-icon.png`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, and `images/logo.png` have opaque `#FFCB05` corner pixels; `icon-maskable-512.png` has every non-`#FFCB05` pixel within the centered circle of radius 204.8px.
- [ ] `site.webmanifest` parses as JSON with the required names, colors, icon sizes, purposes, and no `display`, `start_url`, or `scope` keys.
- [ ] `images/og-default.png` is 1200x630 with `#001228` corners, `#FFCB05` tile pixels, and non-background text pixels in both the wordmark and tagline regions.
- [ ] Loading any web page renders `<link>` tags for the SVG icon, 32 PNG icon, 16 PNG icon, ICO fallback, apple-touch-icon, manifest, RSS feed, and a `theme-color` meta tag with `#001228`.
- [ ] GET requests for `/favicon.ico`, `/favicon-16x16.png`, `/favicon-32x32.png`, `/favicon.svg`, `/apple-touch-icon.png`, `/icon-192.png`, `/icon-512.png`, `/icon-maskable-512.png`, `/site.webmanifest`, `/images/og-default.png`, and `/images/logo.png` return 200 with the expected non-HTML content type from the dev server in the extended brand E2E suite.
- [ ] Production smoke verification after `pnpm --filter web build` shows all listed assets in `apps/web/build/client/` and returns 200 with the expected content types from `node server.js`.
- [ ] `pnpm --filter web brand:generate` regenerates the derived files from the source glyph and OG template, passes lint and typecheck, and documents the Chromium install prerequisite with a clear failure message when Chromium is missing.
- [ ] The new web unit test passes with all path, format, dimension, manifest, and pixel assertions; existing `brand.spec.ts` landing-page tests and `meta.test.ts` and `structured-data.test.ts` still pass.
- [ ] Manual visual review of the OG card and icons is recorded in the PR verification section.
- [ ] `pnpm lint`, `pnpm typecheck`, and `pnpm --filter web test` pass.

## Non-goals

- A full visual rebrand or a new custom logo mark.
- Installable PWA behavior: no `display: standalone`, `start_url`, or `scope` in the manifest, and no service worker app-shell or offline navigation fallback.
- Changing the service worker's card-image caching behavior.
- Per-page or per-environment favicon variants, dark/light media-query icon variants, or cache-busting filename hashing.
- Changing the OG or structured-data URL paths or their existing tests.
- Build-time or CI asset generation.
- HTML `<link>` preview meta changes beyond theme-color (no new Open Graph or Twitter tags).

## Decisions

- **Scope: identity bundle (Chris, 2026-12-20).** Cover favicons, apple-touch-icon, manifest icons, theme-color, and the missing `og-default.png` and `logo.png` in one pass. The missing OG and JSON-LD images are live 404s caused by the same absent asset directory. Rejected favicon-only and favicon-plus-app-icons scopes because they leave share previews and structured data broken.
- **Artwork: dark navy trophy on brand yellow (Chris, 2026-12-20).** Reuse the Lucide `Trophy` glyph already shown in `BrandLogo`, in `#001228` on an `#FFCB05` tile. It matches the header, reads at 16px on both light and dark browser chrome, and needs no new design direction. Rejected a new custom mark for scope and approval cost, and rejected yellow-on-navy because it can vanish on dark browser chrome.
- **Manifest: icons-only metadata (Chris, 2026-12-20).** `apps/web/public/sw.js` only caches card images and has no app-shell or navigation fallback, so an installable manifest would promise an experience that is not built. Rejected `display: standalone` and skipping the manifest entirely.
- **Source glyph plus OG template.** `apps/web/brand/trophy.svg` is the glyph-only source and `apps/web/brand/og-card.template.svg` carries the fixed OG layout and copy; the generator composes rounded and full-bleed tiles from the glyph so one mark drives favicons, app icons, maskable icon, logo, and OG card. Rejected treating the tile-only SVG as the source for OG text, since the card needs wordmark and tagline layout.
- **Static files in `apps/web/public/`.** Vite copies `public/` into `build/client/` and `server.js` already serves that directory, so no runtime route or server code is needed. Rejected dynamic resource routes for fixed files.
- **Committed generated outputs plus a dev-only generator.** Binaries are committed so builds and deploys never depend on a browser. The generator uses the existing `@playwright/test` dev dependency, whose Chromium binary is installed separately with `pnpm --filter web exec playwright install chromium` (the root `patchright-core` override keeps the same Playwright API), and writes the ICO container directly, avoiding a new image dependency. Rejected build-time generation and adding an image processing dependency.
- **Generator lives in the typed web project.** Placing `apps/web/scripts/generate-brand-assets.mts` under a new `scripts/**/*.mts` include in `apps/web/tsconfig.json` and using Effect with typed errors keeps it inside `pnpm lint` and `pnpm typecheck` instead of an untyped or lint-exempt script.
- **Dev E2E plus production smoke.** The Playwright config runs the Vite dev server, so the brand E2E covers rendered head tags and dev asset responses, while a separate post-build smoke against `node server.js` proves Express static serving and content types. Rejected claiming the dev E2E validates production serving.
- **Preserve existing brand E2E.** The identity assertions extend the tracked `apps/web/tests/e2e/brand.spec.ts` without altering its landing-page test. Rejected replacing or renaming the existing suite.
- **Theme color `#001228`.** `root.tsx` hardcodes `<html className="dark">`, so the dark navy background token is the matching browser toolbar and manifest color.
- **Preserve existing OG and logo URLs.** `meta.ts` and `structured-data.ts` already emit `/images/og-default.png` and `/images/logo.png`; creating those files avoids code churn and keeps existing tests untouched.

## Open questions

None.

## Risks and rollback

- **Risk:** The generator script fails typed lint project-service parsing or repo restricted-syntax rules. Mitigation: include `scripts/**/*.mts` in `apps/web/tsconfig.json`, write the pipeline with Effect and explicit typed errors, and verify with `pnpm lint` and `pnpm typecheck`.
- **Risk:** Playwright Chromium is not installed by `pnpm install`, so regeneration fails on a fresh checkout. Mitigation: document `pnpm --filter web exec playwright install chromium` in the script and runbook, and emit an actionable error if browser launch fails; builds and CI never run the generator.
- **Risk:** Rasterization differs across Chromium or font versions if the generator is rerun. Mitigation: generated PNGs and ICO are committed, CI does not regenerate them, tests validate format, dimensions, and pixel samples rather than exact bytes, and the OG template uses a fallback font stack.
- **Risk:** iOS applies its own mask to apple-touch icons, so transparent or pre-rounded corners would render as black or double-rounded artifacts. Mitigation: generate `apple-touch-icon.png` from an opaque full-bleed variant and assert opaque corners in the unit test.
- **Risk:** Android maskable icons crop to a circle or squircle and could clip the glyph. Mitigation: generate `icon-maskable-512.png` with the glyph in the 240x240 central box and assert all non-background pixels fall inside the radius 204.8px safe circle.
- **Risk:** A referenced asset is deleted or renamed later and tabs/share cards silently 404 again, or production serving diverges from dev. Mitigation: the unit test checks every referenced path resolves, the brand E2E checks rendered tags and dev fetches, and the production smoke checks built output through `node server.js`.
- **Risk:** Express static serves public files with `maxAge: "1h"`, so visitors who cached an old icon may see it for up to an hour after deploy. Mitigation: accept the existing header; no cache-busting requirement in this pass.
- **Risk:** Text or glyph composition mistakes pass automated pixel-presence checks. Mitigation: the required manual visual review checks spelling, glyph rendering, contrast, and clipping, and records evidence in the PR.
- **Rollback:** Revert the commit that adds the files, generator, links, meta tag, and tests. No Firestore, BigQuery, infrastructure, or routing migration is involved; removing the links restores the previous head output.
