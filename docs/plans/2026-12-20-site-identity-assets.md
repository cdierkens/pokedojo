---
title: Site identity assets and favicons
status: shipped
date: 2026-12-20
---

# Site identity assets and favicons

## Source

- Spec: `docs/specs/2026-12-20-site-identity-assets.md`
- Brief: None. This spec came directly from a 2026-12-20 audit and brainstorming session and does not have a separate brief.
- Challenge: `docs/reports/challenge-artifact-plan-2026-12-20-site-identity-assets-round-2.report.json` (pass, round 2)

## Approach and decisions

Build one source glyph and OG template, a dev-only Effect generator that composes every tile and raster output, and wire the generated files into the existing root route.

- `apps/web/brand/trophy.svg` holds the Lucide Trophy glyph paths from the installed `lucide-react` package in `#001228` on a transparent 24x24 viewBox. The generator composes the yellow tile, rounded corners, padding, and full-bleed variants from that glyph.
- `apps/web/brand/og-card.template.svg` holds the fixed 1200x630 layout, typography, and copy with an `{{ICON}}` placeholder; the generator injects the glyph tile and rasterizes it.
- `apps/web/scripts/generate-brand-assets.mts` is a dev-only Node script written with Effect for async work and explicit typed errors so it passes the repo's lint rules. It launches Chromium from the existing `@playwright/test` dependency, waits for the browser binary install prerequisite, screenshots SVG pages with `omitBackground: true` to RGBA PNGs, and assembles the ICO container from the 16px and 32px PNG buffers in Node without a new dependency.
- `apps/web/tsconfig.json` adds `scripts/**/*.mts` to `include`, so `pnpm typecheck` and ESLint's project service cover the generator. `apps/web/package.json` gains `brand:generate`.
- `apps/web/app/root.tsx` `links()` adds the icon, apple-touch, and manifest entries alongside the existing RSS alternate; `Layout` adds the `theme-color` meta tag.
- `apps/web/app/lib/site-assets.test.ts` checks every referenced path resolves and decodes 8-bit non-interlaced PNG pixels (color type 2 RGB and color type 6 RGBA) with Node built-ins (`node:fs`, `node:zlib`) to assert favicon rounded-corner transparency, opaque colors, the maskable safe circle, and OG background/tile/text pixel regions; it parses `favicon.svg` with the jsdom `DOMParser` to check the SVG root, viewBox, and brand colors. Rounded favicon screenshots with transparent corners emit RGBA PNGs, while full-bleed opaque screenshots emit RGB PNGs, so the decoder handles both color types.
- The existing `apps/web/tests/e2e/brand.spec.ts` gains identity head and dev-server fetch assertions without changing its landing-page test. Production build copy and Express serving are verified separately after `pnpm --filter web build` by starting `node server.js` on an ephemeral port.

## Rejected alternatives

- **Dynamic resource routes for icons:** fixed files need no runtime generation; `apps/web/public/` is already copied and served.
- **Build-time generation:** would make deploys depend on Chromium; committed outputs keep build and CI simple.
- **Adding an image processing dependency (`sharp`, `png-to-ico`, and similar):** Playwright Chromium is already present for E2E and ICO wrapping is a small header plus PNG buffers.
- **Treating Playwright E2E as production serving proof:** `apps/web/playwright.config.ts` starts the Vite dev server, not Express `server.js`; a separate production smoke covers static serving.
- **Replacing or renaming `brand.spec.ts`:** the tracked file already owns landing-page brand coverage; identity assertions extend it.
- **Installable PWA manifest:** the service worker only caches card images, so no `display`, `start_url`, or `scope`.

## Repo facts

- `apps/web/public/` contains only `sw.js`; a repo glob finds no `.ico`, `.png`, or `.svg` assets (`apps/web/public/sw.js`).
- `apps/web/app/root.tsx` `links()` returns only `/feed.xml` (lines 123-127); `Layout` head contains only charset and viewport plus `<Meta />` and `<Links />` (lines 79-84); `<html className="dark">` is hardcoded (line 78).
- `apps/web/app/lib/meta.ts` line 3 sets `DEFAULT_OG_IMAGE` to `https://pokedojo.pro/images/og-default.png`; `apps/web/app/lib/structured-data.ts` lines 33 and 59 point Organization and Article publisher logos at `https://pokedojo.pro/images/logo.png`; neither file exists in `apps/web/public/` or `apps/web/build/client/`.
- `packages/ui/src/components/BrandLogo.tsx` renders Lucide `Trophy` plus `PLATFORM_NAME`; `packages/ui/src/globals.css` lines 22-24 define `--brand: 48 100% 51%` (#FFCB05), `--brand-foreground: 213 100% 8%` (#001228), and accent dark gold (#C7A008).
- `node_modules/.pnpm/lucide-react@0.577.0_react@19.2.8/node_modules/lucide-react/dist/esm/icons/trophy.js` defines the six stroke paths for the Trophy glyph under ISC.
- `apps/web/server.js` serves `build/client/assets` immutable for 1 year and `build/client` with `maxAge: "1h"` through `express.static` (lines 15-16); it needs no change for files in `public/`.
- `apps/web/playwright.config.ts` starts `pnpm run dev` (Vite on `http://localhost:5173`) and splits `workshop` and `content` projects; `brand.spec.ts` runs in `content`.
- `apps/web/tests/e2e/brand.spec.ts` is tracked and tests landing-page copy, links, tab order, and focus rings; it must keep passing.
- `apps/web/tsconfig.json` includes app, test, tests, and config files but not `scripts/`; `packages/config/eslint.config.js` uses `projectService: true`, ignores `**/public/**`, bans `try`, `throw`, `new Promise`, `Promise.all`, and `console`, and otherwise lints script files under the web package.
- `apps/web/package.json` has `@playwright/test` in devDependencies and no Playwright browser dependency; root `package.json` overrides `playwright-core` with `patchright-core@^1.60.2`; CI installs Chromium only in the E2E job via `pnpm --filter web exec playwright install chromium --with-deps` (`.github/workflows/ci.yml` line 117).
- Local Node is v26.5.0 and root engines require Node >=24, so `node scripts/generate-brand-assets.mts` works with native type stripping.
- `apps/web/app/lib/meta.test.ts` asserts the `og-default.png` URL; `apps/web/app/lib/structured-data.test.ts` does not mention `/images/logo.png`, so logo path coverage belongs to the new asset test.
- Existing web tests already import `node:fs` and `node:path` under the jsdom Vitest environment, so reading `apps/web/public/` and decoding PNG buffers in `site-assets.test.ts` follows current test setup (`apps/web/vite.config.ts` test section).
- `apps/web/app/root.tsx` `headers()` sets security headers but no CSP that would block same-origin icons or manifest.

## Slices

### Slice 1: Favicon in the browser tab from the source glyph and generator

- **Value:** Any route serves `/favicon.ico`, 16px and 32px PNGs, and `/favicon.svg`, and the document head links them, so the tab shows the PokeDojo trophy instead of a blank default icon.
- **Scope:** Add `apps/web/brand/trophy.svg`; add `apps/web/scripts/generate-brand-assets.mts` with Effect-based error handling, Playwright Chromium launch with an actionable missing-browser error that prints the exact command `pnpm --filter web exec playwright install chromium`, SVG rasterization, rounded-tile favicon rendering, and ICO container writing; add `scripts/**/*.mts` to `apps/web/tsconfig.json`; add `brand:generate` to `apps/web/package.json`; generate `favicon.ico`, `favicon-16x16.png`, `favicon-32x32.png`, and `favicon.svg`; add icon entries to `root.tsx` `links()` while preserving `/feed.xml`; add `site-assets.test.ts` with path, PNG dimension, ICO header/size, pixel, and SVG parse checks for the favicon files, including transparent pixels outside the rounded corners of the PNG favicons and of the PNG images embedded in `favicon.ico`, plus present `#FFCB05` tile and `#001228` glyph pixels and a parsed `favicon.svg` root/viewBox/color check; extend `brand.spec.ts` with rendered head icon links and dev-server fetch assertions for the favicon URLs. Excludes app icons, manifest, theme-color, OG image, and logo image.
- **Touches:** `apps/web/brand/trophy.svg`, `apps/web/scripts/generate-brand-assets.mts`, `apps/web/public/favicon.ico`, `apps/web/public/favicon-16x16.png`, `apps/web/public/favicon-32x32.png`, `apps/web/public/favicon.svg`, `apps/web/tsconfig.json`, `apps/web/package.json`, `apps/web/app/root.tsx`, `apps/web/app/lib/site-assets.test.ts`, `apps/web/tests/e2e/brand.spec.ts`.
- **Acceptance criteria:** Spec requirements 1, 3, 4, 5, 12 (icon entries), 15 (favicon outputs), 16, 17, 18, 20 (favicon path, dimension, ICO, transparent-corner, tile/glyph pixel, and SVG parse checks), 22 (favicon assertions), and 24 remain on track; the existing `brand.spec.ts` landing-page test is unchanged and passes.
- **Verification:** Run `pnpm --filter web exec playwright install chromium` if the browser binary is absent; `pnpm --filter web brand:generate`; confirm the four favicon files exist and `favicon.ico` contains 16 and 32 entries; `pnpm --filter web exec vitest run app/lib/site-assets.test.ts`; `pnpm --filter web lint`; `pnpm --filter web typecheck`; run the content E2E for `tests/e2e/brand.spec.ts` with the existing emulator/Firestore environment (`bash scripts/with-firebase-emulators.sh --client-only pnpm --filter web test:e2e --project=content -- tests/e2e/brand.spec.ts`). Also test the missing-Chromium path by temporarily pointing `PLAYWRIGHT_BROWSERS_PATH` at an empty directory and confirming the error includes `pnpm --filter web exec playwright install chromium` and the process exits non-zero.
- **Docs updates:** None.
- **Depends on:** None.
- **Rollback or stop:** Revert the slice commit to remove the favicon files, links, source, script plumbing, and tests. Stop if Effect-based generator code cannot satisfy ESLint/typecheck without an eslint-disable or tsconfig override beyond the planned include, or if a new dependency seems required.

### Slice 2: App icons, manifest, apple-touch icon, and theme color

- **Value:** iOS and Android home-screen shortcuts use the PokeDojo mark, the manifest carries icons and navy colors without installability promises, and the browser chrome matches the dark site via `theme-color`.
- **Scope:** Extend the generator to emit `apple-touch-icon.png` (180, opaque full-bleed), `icon-192.png`, `icon-512.png`, `icon-maskable-512.png` (glyph in the 240x240 central box inside the radius 204.8px safe circle), and `site.webmanifest` with the spec's exact keys and omitted fields; add `apple-touch-icon` and `manifest` entries to `root.tsx` `links()`; add `<meta name="theme-color" content="#001228" />` to `Layout`; extend `site-assets.test.ts` with opaque `#FFCB05` corner checks, maskable non-background pixel distance checks, and manifest JSON shape/icon path checks; extend `brand.spec.ts` with the new head tags and dev-server fetch assertions. Excludes OG image and logo image.
- **Touches:** `apps/web/scripts/generate-brand-assets.mts`, generated files under `apps/web/public/`, `apps/web/app/root.tsx`, `apps/web/app/lib/site-assets.test.ts`, `apps/web/tests/e2e/brand.spec.ts`.
- **Acceptance criteria:** Spec requirements 6, 7, 8, 9, 12 (apple-touch and manifest entries), 13, 15, 16, 17, 18, 20 (app icon/manifest pixel and JSON checks), 22 (app icon/manifest assertions), and 24.
- **Verification:** Regenerate with `pnpm --filter web brand:generate`; confirm dimensions with `pnpm --filter web exec vitest run app/lib/site-assets.test.ts`; verify manifest parses with the required keys and no `display`, `start_url`, or `scope`; `pnpm --filter web lint`; `pnpm --filter web typecheck`; rerun the content E2E for `brand.spec.ts`; check generated PNGs decode as 8-bit non-interlaced RGB (type 2) for full-bleed icons and opaque where required.
- **Docs updates:** None.
- **Depends on:** Slice 1.
- **Rollback or stop:** Revert the slice commit. Stop if Chromium output uses a PNG color type other than 2 or 6 or interlacing that the test decoder does not handle; extend the decoder rather than dropping pixel assertions, and ask if the safe-circle geometry proves incompatible with the chosen glyph padding.

### Slice 3: Social share card and JSON-LD logo images

- **Value:** `/images/og-default.png` and `/images/logo.png` resolve so social previews and Organization/Article JSON-LD point at real branded images, while existing metadata URL contracts stay unchanged.
- **Scope:** Add `apps/web/brand/og-card.template.svg` with the fixed 1200x630 layout, Inter/Arial/Helvetica fallback stack, `#FFCB05` wordmark, `#FFFFFF` tagline, and `{{ICON}}` placeholder; extend the generator to produce `images/og-default.png` (1200x630) and `images/logo.png` (512 opaque full-bleed tile matching `icon-512.png`); extend `site-assets.test.ts` with logo dimensions/opacity and OG pixel assertions for `#001228` background, `#FFCB05` tile, and non-background text pixels in wordmark and tagline regions; extend `brand.spec.ts` to fetch both `/images/` URLs; keep `meta.ts` and `structured-data.ts` URL constants unchanged. Perform and record the manual visual review of the OG card and icons. Excludes changing share meta tags, copy, or URL paths.
- **Touches:** `apps/web/brand/og-card.template.svg`, `apps/web/scripts/generate-brand-assets.mts`, `apps/web/public/images/og-default.png`, `apps/web/public/images/logo.png`, `apps/web/app/lib/site-assets.test.ts`, `apps/web/tests/e2e/brand.spec.ts`.
- **Acceptance criteria:** Spec requirements 2, 10, 11, 14, 15, 16, 17, 18, 20 (logo and OG checks), 21, 22 (image URL assertions), and 24; `apps/web/app/lib/meta.test.ts` and `apps/web/app/lib/structured-data.test.ts` pass unchanged.
- **Verification:** Regenerate; `pnpm --filter web exec vitest run app/lib/site-assets.test.ts app/lib/meta.test.ts app/lib/structured-data.test.ts`; `pnpm --filter web lint`; `pnpm --filter web typecheck`; rerun the content E2E for `brand.spec.ts`; open `apps/web/public/images/og-default.png` and the icons to verify spelling `PokeDojo` and `Master Every Matchup.`, glyph rendering, contrast, and no clipping, then capture the review result for the PR verification section.
- **Docs updates:** None.
- **Depends on:** Slice 2.
- **Rollback or stop:** Revert the slice commit; existing `meta.ts` and `structured-data.ts` URLs return to their prior unresolvable state. Stop if text pixel checks are too brittle across Chromium renders and adjust the template or region sampling with human visual review instead of weakening the copy requirement.

### Slice 4: Production build copy and Express serving verification

- **Value:** Confirm the shipped build contains every identity asset and production Express serves each URL with the expected status and content type, plus the full lint, typecheck, unit, and E2E verification pass.
- **Scope:** Verification only; fix any defect discovered in earlier slices without expanding scope. Confirm `build/client/` contains all eleven outputs and fetch every URL from a running `node server.js` on an ephemeral port. Run the complete required checks. No new production behavior expected and no `server.js` change.
- **Touches:** Read-only checks on `apps/web/build/client/`, `apps/web/server.js`, and the full web package; fixes, if needed, stay within files already owned by slices 1-3.
- **Acceptance criteria:** Spec requirement 23 plus the full acceptance criteria list from the spec; production responses are 200 with expected content types and never HTML fallbacks.
- **Verification:** Run `pnpm --filter web build`; assert each listed file is non-empty in `apps/web/build/client/`; start `PORT=4183 node server.js` from `apps/web` in the background, then `curl -sS -o /dev/null -w "%{http_code} %{content_type}\n"` for `/favicon.ico`, `/favicon-16x16.png`, `/favicon-32x32.png`, `/favicon.svg`, `/apple-touch-icon.png`, `/icon-192.png`, `/icon-512.png`, `/icon-maskable-512.png`, `/site.webmanifest`, `/images/og-default.png`, and `/images/logo.png`, expecting 200 with `image/x-icon` or `image/vnd.microsoft.icon`, `image/png`, `image/svg+xml`, `application/manifest+json`, and no `text/html`; stop the server. Run `pnpm lint`, `pnpm typecheck`, and `pnpm --filter web test`; rerun the content E2E for `brand.spec.ts`; record the production smoke and manual visual review evidence in the PR verification section.
- **Docs updates:** None.
- **Depends on:** Slices 1-3.
- **Rollback or stop:** No production behavior change to roll back beyond slices 1-3. Stop if production returns HTML fallbacks or a content type requires a `server.js` change, since `server.js` changes are outside this spec.

## Risks and stop points

- Generator lint/typecheck constraints: `apps/web/tsconfig.json` must include `scripts/**/*.mts` and the script must avoid banned syntax and `console`; stop if the planned Effect approach needs an eslint-disable or lint override.
- Playwright Chromium availability: regeneration requires `pnpm --filter web exec playwright install chromium`; the script must fail clearly with that exact command in the error when the binary is missing, and build/test/CI must never run it.
- PNG decoder assumptions: generated screenshots decode as 8-bit non-interlaced PNGs of color type 2 (RGB, full-bleed opaque) or color type 6 (RGBA, transparent rounded corners); if Chromium emits another color type, extend the test decoder rather than weakening pixel checks.
- OG typography and text pixel checks: the fallback font stack avoids custom font installation, but region sampling must be validated against the rendered output; the manual visual review remains required evidence.
- E2E environment: the `content` project runs against the existing dev Firestore and emulator setup in CI; if local credentials are unavailable, use the `local-e2e` workflow rather than stubbing data or skipping the existing landing-page test.
- Production smoke content types: if Express reports a different mime type than expected, determine whether it is an acceptable standard value or a real defect before changing behavior; a required `server.js` change stops the plan for a human decision.
- Cache: existing `maxAge: "1h"` on static files is accepted; no cache-busting work is planned.

## Out of scope

- Full rebrand or custom logo design.
- Installable PWA behavior, manifest `display`/`start_url`/`scope`, or service worker app-shell/offline work.
- Changes to `apps/web/public/sw.js` caching behavior.
- Per-page or theme-variant icons, filename hashing, or cache header changes.
- Changing OG/structured-data URL paths or adding new Open Graph/Twitter tags.
- Build-time or CI asset generation, new image dependencies, or tracker/ticket writes.
