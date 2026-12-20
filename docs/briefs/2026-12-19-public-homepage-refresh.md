---
title: Public homepage refresh for the live product
status: active
date: 2026-12-19
---

# Public homepage refresh for the live product

## Selected discovery

`docs/discoveries/2026-12-19-show-off-ready-site.md`, candidate 1: "Rebuild the public homepage around what actually ships." H1 selection was recorded under `## Selection` on 2026-12-19 by Chris, and the discovery is now `status: active`.

## Problem and current state

The public homepage at `https://pokedojo.pro/` still presents the Phase 1 Archive + Dojo funnel. It shows the hero "The Archive + The Dojo", copy saying "Free strategy articles and glossary. Interactive training coming soon.", a waitlist email form, three article cards, two buttons to Articles and Glossary, and a coming-soon Dojo section tied to the waitlist. It never mentions the live Toolbelt.

Visitors arriving today see a coming-soon page while `Toolbelt` (Deck Legality Check, Deck Workshop, Card Search), `Academy`, `Articles`, and `Newsletter` are live in production. The top navigation already exposes Academy, Articles, Newsletter, and Toolbelt. The legacy "Archive" covered glossary, articles, and newsletter. `CONTEXT.md:9-29` now defines those as separate surfaces: Academy (Build, Learn, and Play guides plus Glossary) and The Dispatch (Articles plus the Dojo Dispatch newsletter archive), alongside Toolbelt and the future Dojo. The home page's "Explore the Archive" section shows three article previews plus buttons to Articles and Glossary, so it straddles The Dispatch and Academy, and "Archive" appears nowhere in the current nav. For the show-off goal, the first screen contradicts the shipped product and buries the tools.

Current mechanics:

- The homepage loader reads up to three article files from `app/content/articles` in filesystem order (`apps/web/app/routes/_index.tsx:51-80`). Unlike the Articles index, it does not sort by `publishedAt` (`apps/web/app/routes/articles._index.tsx:42-56`), so "recentArticles" are not guaranteed to be the newest. It caches at `public, max-age=3600, s-maxage=86400`.
- The homepage action validates email with an inline Effect Schema (`_index.tsx:17-25`) and calls `addToWaitlist` through `ScopedDbLive` (`_index.tsx:30-35`). Validation failures return 400 JSON; storage failures log and return 500 JSON.
- The homepage `meta()` uses `buildMeta` with `type: "website"` and `noSuffix: true` (`_index.tsx:219-227`), and renders `webSiteJsonLd()` plus `organizationJsonLd()` (`_index.tsx:91-92`).
- Homepage CTAs are `Button` elements with `onClick={() => navigate(...)}` (`_index.tsx:181-190`), while list pages use Router `Link` cards (`articles._index.tsx`, `academy._index.tsx`, `toolbelt._index.tsx`).

Affected users: first-time visitors, returning players landing on `/`, and Chris when sharing the site. Affected downstream pieces: `WaitlistForm` and its test, the e2e brand test that asserts the waitlist form, the Firestore waitlist collection, the CLI newsletter sender, and current-state docs.

## Verified evidence

1. `apps/web/app/routes/_index.tsx:93-130` shows the hero copy "The Archive + The Dojo", "Interactive training coming soon.", and the waitlist form. `:195-214` shows the coming-soon Dojo section and "Join the waitlist above to get early access."
2. `apps/web/app/routes/_index.tsx:132-193` renders only "Explore the Archive" content, three article preview cards, and buttons for "Browse Articles" and "Explore Glossary". There is no Toolbelt section or link in the file.
3. Live `curl` checks on 2026-12-19: `/`, `/articles`, `/academy`, `/newsletter`, `/toolbelt`, `/toolbelt/deck-check`, `/toolbelt/card-search`, and `/toolbelt/workshop` return 200. `/toolbelt/deck-audit`, `/dojo`, `/gyms`, and `/showcase` return 404.
4. Visible live `https://pokedojo.pro/` text matches `_index.tsx`: "PokeDojo Academy Articles Newsletter Toolbelt ... The Archive + The Dojo ... Interactive training coming soon ... Explore the Archive ... The Dojo Coming Soon".
5. `apps/web/app/lib/feature-flags.server.ts:48-54` defines nav items as Academy, Articles, Newsletter, Toolbelt, and a flag-gated Dojo. Flags default academy, card-search, and tracker-sync on, and deck-radar and dojo off (`:5-11`), with dev/local contexts forcing all on (`:35-38`). The live site shows the four visible items.
6. `apps/web/app/routes/toolbelt._index.tsx:39-113` lists Deck Legality Check, Deck Health Audit, Deck Workshop, and Card Search. Deck Health Audit renders only when `deck-radar` is enabled (`:58-76`). Live `/toolbelt` shows the three enabled tools.
7. `apps/web/app/routes/articles._index.tsx:42-56` sorts articles by `publishedAt`; `_index.tsx:61-74` does not sort before `.slice(0, 3)`. There are 13 `.mdx` files in `apps/web/app/content/articles`.
8. `apps/web/app/routes/_index.tsx:21-42` wires the waitlist action to `addToWaitlist` from `@pokedojo/db`; `packages/db/src/index.ts:19` exports it. `apps/web/app/components/WaitlistForm.tsx` is the only UI consumer, and `apps/web/app/components/WaitlistForm.test.tsx` tests its input and button.
9. `apps/web/tests/e2e/brand.spec.ts:3-13` is the only test asserting the waitlist form on `/`; it expects the brand, the waitlist email input, and Join button. `apps/web/tests/e2e/account.spec.ts:5-12,21-26` also loads `/` to assert the header Sign in link. There is no route unit test for `_index.tsx`.
10. `apps/web/app/routes/_index.tsx:219-227` sets page meta; `apps/web/app/lib/meta.ts:11-36` builds title, description, OG, Twitter, and canonical tags. Articles and Academy chapter routes also emit Article and Breadcrumb JSON-LD (`apps/web/app/routes/articles.$slug.tsx:176-186`, `apps/web/app/routes/academy.$guide.$chapter.tsx:111-121`).
11. `docs/specs/2026-09-24-showcase.md:3-21` and `apps/web/app/routes/showcase.tsx:41-47` show the technical tour is owner-gated and 404 in production. It is not a substitute for the public homepage.
12. `docs/discoveries/2026-12-19-show-off-ready-site.md` records five audited comparables on 2026-12-19 (Limitless TCG, JustinBasil, Training Court, Full Bench, PTCG Tools) and ranks the homepage rebuild first. All five surface live value or direct job-based entry points on their home pages.
13. `docs/agents/ui-guidelines.md` requires primitive-first controls from `packages/ui`, semantic tokens, complete pending/empty/error states, and no hand-rolled controls. `packages/ui/src/index.ts` exports Button, Panel, Badge, CopyButton, H1/H2/P, Skeleton, EmptyState, Field, Input, and related primitives.
14. `docs/INDEX.md` previously said Cloud Run served a "hello" placeholder, listed deploying the web app as launch work, listed building Card Search as post-launch, and listed 7 articles and 24 Academy guides. Live checks, source, and current GitHub issue states refute those stale facts. `docs/INDEX.md` was reconciled in place (see Current-state doc updates).
15. `gh issue view 2` shows the Launch Phase 1 PRD is closed; it framed the waitlist and landing page for the pre-Toolbelt phase. Open issue #110 (nav restructure) and open issue #113 (content cross-linking) are related but do not cover the homepage rebuild.
16. Git history: `_index.tsx` last changed in `1a5bee34` (perf, 2026-08-30) and `13e8792d` (usability, 2026-08-21). No recent commit refreshed the home positioning after the Toolbelt features shipped.
17. `apps/web/app/routes/newsletter._index.tsx` exports only a loader, and `newsletter.$editionId.tsx` is read-only. The homepage waitlist action is the only email POST action in `apps/web/app/routes`. `scripts/send-newsletter.mts` is a CLI MailerSend sender, and `infra/web.ts:7` states MailerSend is used only by the CLI send script, not the web app. No web newsletter subscribe or unsubscribe endpoint exists, and no Loops.so integration exists in code.

## Callers, dependencies, and prior art

- Route: `/` is `apps/web/app/routes/_index.tsx` via `flatRoutes()` in `apps/web/app/routes.ts`. Root layout `apps/web/app/root.tsx:94-114` supplies the sticky nav, main container, footer, and notification area, and the homepage renders inside it.
- Nav visibility is feature-flag driven (`apps/web/app/root.tsx:129-134`, `apps/web/app/lib/feature-flags.server.ts:56-63`). Production currently exposes Toolbelt, Academy, Articles, and Newsletter.
- Surface mapping: the legacy Archive covered glossary, articles, and newsletter. `CONTEXT.md:9-29` defines those as Academy (guides plus glossary) and The Dispatch (articles plus newsletter archive, with nav items Articles and Newsletter). Homepage copy should name those surfaces individually rather than label articles and newsletter as Academy.
- Content data: article previews come from local MDX files parsed by `parseArticleFile` (`apps/web/app/lib/frontmatter.ts`). All 13 articles live in `apps/web/app/content/articles`. Academy has 25 chapters across Build, Learn, and Play (11/7/7 in `CONTEXT.md:35-67` and `apps/web/app/routes/academy._index.tsx:11-30`).
- Waitlist and newsletter: the only email POST action in `apps/web` is the homepage waitlist action, and it writes to Firestore via `addToWaitlist` (`_index.tsx:21-42`, `packages/db/src/firestore.ts:53-75`). Newsletter routes are read-only. Sending today is a CLI path: `scripts/send-newsletter.mts:9,15,80-82` reads subscribers with `listWaitlistEmails` from the Firestore waitlist collection and sends through MailerSend. `packages/email/src/mailersend.ts:5-14` exposes only `sendBulk` and `sendEmail`, with no contact or list subscription API. `apps/web/package.json` has no `@pokedojo/email` dependency, `MAILERSEND_API_KEY` and `MAILERSEND_FROM_EMAIL` are read only by `scripts/send-newsletter.mts:8,31-43`, and `infra/web.ts:7` says MailerSend is used only by the CLI send script. The homepage newsletter signup decision depends on list destination: writing to the existing Firestore waitlist collection can reuse the CLI send path with a new subscribe action, while a MailerSend audience or contacts list would need a new contacts client, an `apps/web` dependency, and Cloud Run secret wiring.
- Live tool routes: `/toolbelt/deck-check`, `/toolbelt/card-search`, `/toolbelt/workshop`, `/academy`, `/articles`, `/newsletter`. Card Search requires a query before running and uses `CardFunctionSearchLive` (`apps/web/app/routes/toolbelt.card-search.tsx:29-77`); no public sample-results endpoint exists today.
- Waitlist replacement: replacing the waitlist form with a newsletter signup means `WaitlistForm.tsx` and its test become unused unless reused for the signup UI, and the e2e brand test must change. `addToWaitlist` remains exported from `@pokedojo/db`, and the `waitlist` Firestore collection stays today's subscriber source for `scripts/send-newsletter.mts` unless signup moves to a MailerSend list. No data migration is implied if signup writes to the existing collection.
- Duplicate card markup: home article previews and `apps/web/app/routes/articles._index.tsx` cards share layout classes but are separately implemented. `Panel`, `Badge`, and `Link` patterns exist for reuse.
- Prior art: `docs/superpowers/specs/2026-05-19-pokedojo-mvp-design.md` describes the two-tier Archive + Dojo funnel and waitlist. It is an old draft design that predates the live Toolbelt. `docs/specs/2026-09-24-showcase.md` provides an authored inventory of demo artifacts but is owner-only and internal.

## Constraints and accepted decisions

- Product surfaces and nav model in `CONTEXT.md:9-29`: Academy, The Dispatch (Articles plus Newsletter), and Toolbelt are free. Dojo is future and paid. Monetization is explicitly deferred by Chris for this pass.
- Do not present `deck-radar` or `dojo` routes as live in production. Both default off and return 404 live. Deck Audit is tracked as discovery candidate 4, with open PRD #12 and open bug #440 (the consistency-setup axis always scores zero). The feature remains flag-gated and out of scope for the homepage refresh.
- Newsletter scope: newsletter pages are read-only and MailerSend is CLI-only today (`infra/web.ts:7`). The homepage newsletter signup adds a new subscribe route action. If signup writes to the existing Firestore `waitlist` collection, `scripts/send-newsletter.mts` already sends from that collection. If it targets a MailerSend audience or contacts list, it also needs a contacts/list client in `packages/email`, an `apps/web` dependency, and Cloud Run secret wiring for MailerSend credentials.
- Homepage email capture decision (Chris, 2026-12-19): replace the waitlist email form with a newsletter signup. This work includes a new subscribe route action and email wiring; list destination, consent, and unsubscribe handling need to be defined in the spec. The list destination determines whether the action writes to the existing Firestore waitlist collection or requires new MailerSend contacts client work, web dependency, and Cloud Run secrets.
- `apps/web` is React Router v8 SSR (`AGENTS.md`, `docs/agents/version-baseline.md`, `CONTEXT.md:101,230`). Data loading uses loaders, mutations use actions, Forms, and fetchers, and side effects use Effect-TS (`AGENTS.md`, `CONTEXT.md`). `apps/web` must not call external APIs directly; reads go through `@pokedojo/db` services or local MDX.
- UI rules: compose primitives from `@pokedojo/ui`, use semantic Tailwind tokens only, give every async action a pending state, and make empty and error states explicit (`docs/agents/ui-guidelines.md`).
- Data integrity: no fabricated defaults or placeholders (`CONTEXT.md:91-95`). Any live preview must come from real data or be omitted.
- Version baseline: React 19.2.8, React Router 8.3.1, Tailwind 3.4.19, Effect 3.21.2 (`AGENTS.md`).
- SEO plumbing already exists: `buildMeta`, JSON-LD, sitemap, llms.txt, and RSS. New homepage copy should keep the canonical URL and `type: "website"`.
- The existing E2E `brand.spec.ts` must be updated with the new home behavior. CI runs unit tests and e2e before web deploy (`.github/workflows/ci.yml:219-256`).

## Unknowns and unverified claims

- Show-off audience (competitive players vs technical partners) is not settled. The discovery ranked for players and treated partner proof as candidate 5.
- Existing waitlist subscriber counts were not inspected. MailerSend audience and contacts configuration was not inspected; `packages/email` has no contact or list client today. The waitlist-to-newsletter signup decision is resolved (see Constraints); list destination, consent, and unsubscribe details remain open for the spec.
- No analytics were queried. Home traffic mix, tool entry conversion, and referral sources are unknown. `docs/specs/2026-06-02-site-analytics.md` describes analytics work; usage was not read.
- Whether the homepage should show live previews (sample Card Search result, latest Newsletter edition, article freshness) was not prototyped. Cost, caching, and Firestore load for those previews are unverified.
- The owner-authenticated `/showcase` view was not verified; unauthenticated requests give 404 by design.
- Local `main` is at `de3c2526`. The deployed image was not confirmed to come from this exact commit. The live sitemap includes a 2026-12-17 newsletter edition, so production is recent, but the exact deployed SHA was not verified.
- No design comps or copy approvals exist yet.

## Current-state doc updates

Updated `docs/INDEX.md` in place:

- Changed "Last updated: 2026-05-31" to "2026-12-19".
- Replaced the stale two-tier Archive/Dojo orientation with `CONTEXT.md` product surfaces: The Academy, The Dispatch, The Toolbelt, and The Dojo.
- Annotated Landing Page / Brand as `🟡 Needs refresh` because it still presents the old Archive + Dojo waitlist and omits the live Toolbelt, Academy, and Dispatch surfaces.
- Corrected Articles from 7 MDX files to 13, and Academy from 24 archived guides to 25 chapters across Build, Learn, and Play.
- Added Deck Workshop (`🟢 Built`) and Deck Identity Radar (`🟡 Built, flag off in production`) rows with links to their specs.
- Updated React Router references from v7 to v8 and the version-baseline row from RR 7.15.1 to RR 8.3.1.
- Changed the waitlist row from "Loops.so + DB" to "Firestore" and replaced the Loops.so email-delivery note with the existing MailerSend CLI script state (`scripts/send-newsletter.mts`, no web subscribe/unsubscribe flow).
- Replaced the Open Issues table (which listed closed #2, #65, and #98) with selected current open issues #12, #110, #113, #440, and #511, with a link to the full issue list.
- Removed the stale "Cloud Run image is placeholder" risk row.
- Replaced the "Deploy the real web app" launch item, removed the shipped SEO/meta item, updated Card Search and Auth/subscription entries, and added the homepage refresh as the current launch-critical item with a link to the discovery.
- Replaced the canonical "The Archive" terminology row with The Academy (guides plus glossary) and The Dispatch (articles plus newsletter archive) to match `CONTEXT.md`.

Updated `CONTEXT.md` in place:

- Corrected React Router v7 to v8 in the package-boundary row and tech-stack list (lines 101 and 230) to match `AGENTS.md` and `docs/agents/version-baseline.md`.

No other current-state docs were changed.

## Durable changes (H5)

None. `docs/INDEX.md` canonical terminology was reconciled to the already-accepted `CONTEXT.md` product surfaces by replacing the `The Archive` row with `The Academy` (guides plus glossary) and `The Dispatch` (articles plus newsletter archive). The Toolbelt is described in the orientation section but has no terminology row, and the existing Dojo row is unchanged. `CONTEXT.md` product-surface and glossary sections are untouched; only stale React Router v7 references at lines 101 and 230 were corrected to v8 to match `AGENTS.md` and `docs/agents/version-baseline.md`, which is a current-state version fact, not a durable decision. If a future decision renames or retires those surfaces, route it through H5; do not update accepted ADRs or glossary in this stage.

## Open questions

- Newsletter signup integration details are open for the spec: list destination (existing Firestore waitlist collection vs new MailerSend audience or contacts list), consent copy, unsubscribe handling, and whether the action reuses a Firestore db function or needs a new MailerSend contacts client, web dependency, and Cloud Run secrets. The homepage choice is replacing the waitlist form with newsletter signup, recorded above.
- Who is the primary show-off audience: competitive players, technical partners, or both? (Changes which tools and proof lead.)
- Which live tools should be headlined? Confirmed live: Card Search, Deck Legality Check, Deck Workshop, Academy, Articles, Newsletter. Deck Audit is 404 in production.
- Should the homepage show live data previews (sample search, latest newsletter, meta snapshot), or static feature cards with links? (Affects data dependencies and caching.)
