---
title: Getting PokeDojo ready to show off
status: active
date: 2026-12-19
---

# Getting PokeDojo ready to show off

## Goal and constraints

Chris wants the public site to be something he can proudly show off. Monetization is explicitly out of scope for now, and the current pain is that live features are buried behind multiple clicks.

Constraints from the repo and accepted decisions:

- Product surfaces and navigation are defined in `CONTEXT.md` (Academy, Articles, Newsletter, Toolbelt, future Dojo). Dojo is paid and future; it is not part of this discovery.
- Feature flags live in `apps/web/app/lib/feature-flags.server.ts`; production behavior was verified against `https://pokedojo.pro` on 2026-12-19.
- Existing specs and issues are treated as related work unless they directly cover the candidate.

## Signals observed

- Live production checks on 2026-12-19: `/`, `/articles`, `/academy`, `/newsletter`, `/toolbelt`, `/toolbelt/deck-check`, `/toolbelt/card-search`, and `/toolbelt/workshop` return 200. `/toolbelt/deck-audit`, `/dojo`, `/gyms`, and `/showcase` return 404. The live sitemap includes a newsletter edition dated 2026-12-17, so the deployment is recent.
- The live homepage still presents "The Archive + The Dojo", says "Interactive training coming soon.", shows a waitlist form, and offers only "Browse Articles" and "Explore Glossary" calls to action. It never mentions the Toolbelt. The visible production text matches `apps/web/app/routes/_index.tsx` lines 93-130 and 180-214. A search for `toolbelt` in `_index.tsx` returns zero matches.
- The live nav shows Academy, Articles, Newsletter, and Toolbelt. The Dojo item is hidden by its flag (`apps/web/app/lib/feature-flags.server.ts` lines 48-54). `docs/INDEX.md` is stale in places: it says Cloud Run serves a "hello" placeholder, while the live site returns the real app.
- The Toolbelt index lists Deck Legality Check, Deck Health Audit, Deck Workshop, and Card Search, with Deck Health Audit conditionally rendered on the `deck-radar` flag (`apps/web/app/routes/toolbelt._index.tsx` lines 39-113). The live Toolbelt page shows only Deck Legality Check, Deck Workshop, and Card Search.
- `deck-radar` defaults to `off` in production (`apps/web/app/lib/feature-flags.server.ts` lines 5-11), while `isEnabled` returns true in dev/local contexts (lines 35-38). `toolbelt.deck-audit.tsx` loads only after `requireFlag("deck-radar", request)` (lines 25-28). The route is built and the showcase spec lists it as live, but production returns 404.
- Deck Audit now derives roles from `card_functions`, per commits `fb8836eb` and `d765bf49`. Open issue #440 says the `consistency-setup` axis always scores zero because `VERB_TO_AXIS` has no mapping for it.
- Card Search is two clicks from home (Toolbelt nav, then the Card Search tile). It shows a placeholder with example queries, but the initial page has no prefilled query or sample result. The live route renders an empty state until a query is submitted (`apps/web/app/routes/toolbelt.card-search.tsx` lines 203-214, 310-330).
- Pasting a battle log is buried inside deck management. Games belong to a deck, so the path from home is: Toolbelt nav, Deck Workshop tile, create a deck, land on the deck page, click "Add game" to reveal `AddGameForm`, then paste. The form is mounted behind `showAddGame` state in `apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx` lines 266-335.
- `docs/specs/2026-09-24-showcase.md` describes `/showcase` as the "full technical tour" of the engine, explicitly owner-gated, hidden from nav, and marked `noindex`. The route loader returns 404 unless the verified email matches `SHOWCASE_OWNER_EMAIL` (`apps/web/app/routes/showcase.tsx` lines 41-47). Existing content includes live source health, CLI commands, decklists, game logs, and search queries.
- Search and content plumbing has drifted from what is live. `apps/web/app/routes/sitemap[.]xml.ts` emits `/dojo`, `/gyms`, and `/toolbelt/deck-audit` (all 404 in production) and omits `/toolbelt/card-search` and `/toolbelt/workshop` (both 200 in production). `apps/web/app/routes/llms[.]txt.ts` lists Deck Audit and omits Card Search and Workshop. The live sitemap matches the repo.
- There are zero links to `/toolbelt` anywhere under `apps/web/app/content` (`grep -rn "/toolbelt" apps/web/app/content | wc -l` returns 0 across 55 content files). Academy chapters and articles never route a reader into a tool.
- Recent commits (#508-523) are ingest, workshop, ruleset, and tracker work. The homepage has had perf/usability edits since its positioning, but no refresh around the live Toolbelt.

## Pattern matching

Product category and user job: a free competitive Pokémon TCG reference and training site whose visitor should immediately see what the site does and try a tool or read a guide with minimal friction.

Comparables selected for their live public pages: one data leader, one long-running free content hub, two battle-log viewer/tracker peers, and one multi-product tools hub.

### Limitless TCG

URL: https://limitlesstcg.com/ (accessed 2026-12-19)

- **Table stakes:** Top-level content nav (Cards, Tournaments, Decks), a Tools menu that exposes individual utilities, live meta deck ranking and featured decklists on the home page, recent/upcoming tournaments, and latest posts.
- **What works well:** The home page is the data: "Top Decks" with percentages and a featured decklist immediately prove the product is live. The Tools menu names each tool directly instead of hiding them behind one generic tile.
- **Gaps here:** PokeDojo's home page shows no live tool or data preview. All Toolbelt tools sit behind one Toolbelt page, adding a click before the feature.
- **Do not copy:** Ad and Patreon prompts, and the very dense mega-nav. Not needed for a small site.
- **Differentiation:** PokeDojo can lead with guided learning, function-based card search, and personal deck/log analysis rather than raw tournament data.

### JustInBasil's Pokémon TCG Resources

URL: https://justinbasil.com/ (accessed 2026-12-19)

- **Table stakes:** A resource hub home page grouped by job ("What to Play", "What's Next", "Rotation", "Deck Building", "Other Tools"), direct links into guides, and a dated update note.
- **What works well:** The landing page reads as a directory of what a player wants to do. The dated update note ("December 17th, 2026") signals the site is maintained.
- **Gaps here:** PokeDojo's home page promotes only three recent articles and a coming-soon Dojo; it does not act as a directory of live tools. There is no freshness signal on the home page.
- **Do not copy:** The repeated multi-level dropdown nav and stale teaser comments in the page source.
- **Differentiation:** PokeDojo has interactive tools and structured chapters, not only static guides.

### Training Court

URL: https://trainingcourt.app/ (accessed 2026-12-19)

- **Table stakes:** A task-focused hero ("Paste a battle log. See every turn."), a visual sample of turns and prize maps, and a tournament tracker.
- **What works well:** The hero names the action and the payoff in one line. The sample turn-by-turn and prize map show the output before asking for signup.
- **Gaps here:** PokeDojo's battle-log paste box is behind Toolbelt, Workshop, deck creation, and an "Add game" toggle. The home page never mentions the parser.
- **Do not copy:** Sending the primary "Get started" call to action to `/login`. PokeDojo's anonymous-first workspace can let a visitor try first.
- **Differentiation:** PokeDojo pairs log analysis with card search, deck audit, and written strategies.

### Full Bench

URL: https://fullbench.gg/ (accessed 2026-12-19)

- **Table stakes:** Automatic battle-log tracking, replays, personal stats, and a global meta summary; a low-commitment web option ("Not ready to install? Paste one game and watch it back") beside the download.
- **What works well:** It lowers commitment explicitly, offers a live sample match with timestamp and turn count, and shows a global "This week" stat line.
- **Gaps here:** PokeDojo has no visible sample output or single-game try path on the public site.
- **Do not copy:** Leading with a desktop download and install flow. PokeDojo's web tools should stay first.
- **Differentiation:** PokeDojo's parser feeds a workspace and matchup dossier, not only replay playback.

### PTCG Tools

URL: https://ptcgtools.com/ (accessed 2026-12-19)

- **Table stakes:** A family-of-products hub with one-line descriptions, a clear "what it fits together" story, and direct "open" links to each live product.
- **What works well:** Each tool is named with its job, status ("Live" or "New"), and a direct link. The hub makes the breadth obvious in one scroll.
- **Gaps here:** PokeDojo's public home page does not present its family of live tools at all. The Toolbelt page names them, but only after a click.
- **Do not copy:** Sprawling product sprawl (tournaments, VPN, AI arena) and status badges everywhere if the site only has a few tools.
- **Differentiation:** PokeDojo's tools share one data model and one learning path instead of separate subdomains.

### Synthesis

Table stakes across comparables: the home page shows the product working, names each tool or resource by job, and gives a direct entry point with as little commitment as possible. The strongest peer pattern is a paste-log or sample result above the fold, not a signup wall.

Differentiation opportunities for PokeDojo: put a real Card Search query and its result chips on the front page, show a short battle-log turn/prize-map sample, and connect Academy chapters to the matching tool.

Pages not audited: Limitless advanced search, individual deck pages, and logged-in views; JustinBasil guide pages; Training Court guide/about pages; Full Bench replay and account pages; PTCG Tools sub-sites. PokemonCard.io returned 403 and was not audited.

## Candidates

### 1. Rebuild the public homepage around what actually ships

- **Outcome:** A visitor arriving at `pokedojo.pro` sees the live Toolbelt and Academy, with direct paths into Card Search, Deck Check, Workshop log analysis, and guides, instead of a waitlist for a future Dojo.
- **Evidence:** `apps/web/app/routes/_index.tsx` lines 93-130 and 180-214 show the Archive + Dojo hero, waitlist, "Interactive training coming soon.", and only Articles/Glossary CTAs. No mention of Toolbelt. Live `https://pokedojo.pro/` visible text matches. `/toolbelt`, `/toolbelt/card-search`, `/toolbelt/workshop`, `/academy`, and `/articles` all return 200 live. Comparables (Limitless, JustInBasil, Training Court, Full Bench, PTCG Tools) all present live value or a direct job-based directory on the home page.
- **Impact:** high. The first impression currently contradicts the product and hides every free tool.
- **Confidence:** high. Source, live HTML, and HTTP checks agree.
- **Effort:** medium. One route plus possible preview components, meta/OG updates, tests, and copy/structure decisions. No data-layer change is required.
- **Risk:** low. Marketing surface only; the main risk is over-promising unfinished features or dropping waitlist capture by accident.
- **Reversibility:** reversible.
- **Unknowns:** whether the waitlist should stay, which tools are reliable enough to headline, and whether live data previews (top archetypes or sample search) are desired.
- **What would change the ranking:** a brand/design decision that blocks a rewrite, or evidence that home traffic is negligible compared with content and direct tool links.

### 2. Put the crown-jewel tools one click or zero setup from the front door

- **Outcome:** A visitor can ask Card Search a question or paste a battle log without walking through deck management. A direct "Paste a game log" entry and prefilled sample queries make the two showcase features immediate.
- **Evidence:** `docs/specs/2026-09-24-showcase.md` lines 12-17 calls hybrid card search and the battle-log parser the crown jewels. Card Search takes two clicks from home and starts empty (`apps/web/app/routes/toolbelt.card-search.tsx` lines 203-214, 310-330). Battle-log paste is behind Toolbelt, Workshop, deck creation, deck detail, and the "Add game" toggle (`apps/web/app/routes/toolbelt.workshop.$deckId._index.tsx` lines 266-335; `apps/web/app/features/workshop/AddGameForm.tsx`). Training Court and Full Bench put paste-log entry in their hero, and PTCGL Replay does the same.
- **Impact:** high. It turns buried capabilities into things a visitor can actually try.
- **Confidence:** high. The click paths are explicit in the routes and comparable sites demonstrate the pattern.
- **Effort:** medium. Surfaces: home, Toolbelt index, Workshop routes and `AddGameForm`, and possibly a lightweight sample query row in Card Search. Avoid breaking the domain rule that a Game belongs to a Deck.
- **Risk:** medium. A quick log flow needs a clear owner for the saved game (anonymous workspace, default deck, or demo-only parse), and a public LLM-backed search needs abuse and cost awareness.
- **Reversibility:** reversible.
- **Unknowns:** whether a one-off parse can run without persisting a deck; whether a "quick deck" default is acceptable domain behavior; public query cost and rate limits.
- **What would change the ranking:** if the homepage rewrite alone lifts tool entry enough, or if user research shows visitors bail at deck creation, this rises to first.

### 3. Fix discoverability plumbing so live tools are indexed and linked

- **Outcome:** Sitemap, `llms.txt`, and existing content point at routes that exist and route readers into the relevant tool.
- **Evidence:** `apps/web/app/routes/sitemap[.]xml.ts` lines 20-32 lists `/dojo`, `/gyms`, and `/toolbelt/deck-audit` (all 404 live) and omits `/toolbelt/card-search` and `/toolbelt/workshop` (both 200 live). `apps/web/app/routes/llms[.]txt.ts` lists Deck Audit and omits Card Search and Workshop. Zero `/toolbelt` links exist in `apps/web/app/content` across 55 content files. Open issue #113 asks for a broader cross-linking system.
- **Impact:** medium. Improves search/AI entry and lets guides hand readers to tools.
- **Confidence:** high. Direct route reads and live HTTP checks.
- **Effort:** small. Update two route generators and add contextual calls to action in a first batch of chapters/articles.
- **Risk:** low. SEO and content edits; remove dead URLs rather than index them.
- **Reversibility:** reversible.
- **Unknowns:** actual share of search/AI traffic (analytics not consulted); whether `/dojo` or `/gyms` are about to go live and should stay in the sitemap.
- **What would change the ranking:** analytics showing search and referral traffic is small, or a decision to build the full issue #113 system, which would raise effort.

### 4. Ship Deck Identity Radar to production

- **Outcome:** `/toolbelt/deck-audit` works in production for visitors and appears on the Toolbelt, turning a built tool and dead URL into a live feature.
- **Evidence:** `apps/web/app/routes/toolbelt.deck-audit.tsx` exists with a full action/form. Production returns 404. `deck-radar` defaults to off (`apps/web/app/lib/feature-flags.server.ts` lines 5-11), and dev/local contexts force it on (lines 35-38). `toolbelt._index.tsx` conditionally hides the card. `docs/specs/2026-09-24-showcase.md` lists Deck Audit as live. Open issue #12 is the Deck Health Auditor PRD and open #440 says one axis always scores zero.
- **Impact:** medium-high. Adds a distinctive analysis tool to the Toolbelt and removes a dead linked route.
- **Confidence:** medium. The route and flag are clear, but production quality and the reason for the hold are unverified.
- **Effort:** small. Flip/remove the flag, verify data coverage, and optionally address #440.
- **Risk:** medium. Shipping a radar with a zeroed axis or thin role coverage would undercut trust. The flag may have been left off deliberately.
- **Reversibility:** reversible (turn the flag back off).
- **Unknowns:** why `deck-radar` stayed off after card-search v2; current `card_functions` coverage for Standard decks; whether #440 is a release blocker.
- **What would change the ranking:** a quick smoke test on representative Standard decks showing useful output moves this up, maybe to second because effort is small; evidence of partial or confusing results moves it down until #440 lands.

### 5. Turn `/showcase` into a public proof surface

- **Outcome:** A curated page the owner can send to technical partners or visitors shows the engine and live tools with safe demo artifacts instead of returning 404 to everyone outside the owner account.
- **Evidence:** `docs/specs/2026-09-24-showcase.md` lines 3-21 defines `/showcase` as an owner-gated technical tour with non-goals including public visibility and legal/decomp detail. `apps/web/app/routes/showcase.tsx` lines 41-47 gates on `SHOWCASE_OWNER_EMAIL`; live `/showcase` returns 404. The feature has real content (`apps/web/app/features/showcase/demo-artifacts.ts`, `CopyBlock.tsx`) including live source health and CLI commands. Limitless Labs and PTCG Tools separate a public proof/tool hub from the main product.
- **Impact:** medium. Strong for showing off to technical peers; weaker for a player-facing first impression.
- **Confidence:** medium. The route and gating are certain; whether public exposure is wanted and what must be redacted is not.
- **Effort:** medium. Needs a public route or mode, copy review to remove internal source health/CLI ops details, meta/OG, and links.
- **Risk:** medium. Publishing internal source health, CLI commands, or architecture details may be unwanted; the owner-gated content was never written for public consumption.
- **Reversibility:** reversible.
- **Unknowns:** whether the audience is players or technical partners; whether source catalog health can be shown publicly; whether owner auth on production is configured.
- **What would change the ranking:** if "show off" means a partner/investor tour, this rises; if it means player-facing polish, keep it low or reduce it to a small "how it works" link.

## Ranking

1. **Rebuild the public homepage around what actually ships.** Highest impact on first impression and the clearest evidence of drift. Low risk and reversible, though it needs copy and structure decisions.
2. **Put the crown-jewel tools one click or zero setup from the front door.** Directly answers "buried in multiple clicks" and matches peer patterns, but has more flow and domain design questions than the homepage rewrite.
3. **Fix discoverability plumbing so live tools are indexed and linked.** Small, safe, and concrete; ships quickly alongside or before the larger surface work. Lower upside than the first two.
4. **Ship Deck Identity Radar to production.** Potentially a cheap win, held back by unknown prod quality and open issue #440.
5. **Turn `/showcase` into a public proof surface.** Valuable if the show-off audience is technical, but risks exposing internal detail and helps the player-facing goal less.

## Duplicates and already-solved work

- Open issue #110, "Navigation restructure: simplify to ~5 top-level items with paid content highlighted", overlaps the buried-feature complaint but is about nav item count and paid highlighting. Production already shows four top-level items and Dojo is hidden. It does not cover the stale homepage or the deep tool flows, so it is related, not a duplicate.
- Open issue #113, "Internal cross-linking system: contextual links between content", overlaps candidate 3. Candidate 3 is a minimal fix (sitemap, `llms.txt`, a first batch of links); it can seed or defer to #113.
- Open issue #12, "PRD: Deck Health Auditor", and open issue #440, "map card functions onto the consistency-setup axis", overlap candidate 4. #440 is an open quality signal for the Deck Audit release.
- `docs/specs/2026-09-24-showcase.md` and `apps/web/app/routes/showcase.tsx` cover candidate 5's existing artifact; the candidate is only about whether and how to make a public version.
- `docs/specs/2026-06-02-site-analytics.md` and `infra/analytics.ts` describe analytics that were not queried for this discovery.
- No prior `docs/discoveries/` record exists for this focus.
- Already solved or shipped: the web app is deployed (live routes return 200 despite `docs/INDEX.md` saying Cloud Run is a placeholder), tracker-sync was turned on in production (#498), and Card Search v2 data-plane work landed (#439). Issue scan ran via `gh`; open issues and open PRs were readable.

## Alternatives and non-goals

- Monetization, subscription, and paywall work: explicitly deferred by the user.
- A full visual rebrand or design-system overhaul: not indicated by the evidence; the existing UI primitives are in use.
- More ingest sources, scenarios, or content volume: the problem is surfacing what exists, not adding more.
- Moving the tracker app or desktop capture into the site: separate product, out of scope.
- Collapsing the top nav to fewer than four items: production already shows four, and this does not address the stale home page or tool depth.
- Building a full analytics dashboard: useful later, not needed to decide the show-off surface.

## Assumptions and open questions

Assumptions:

- "Proud to show off" is mainly about the player-facing public site, with technical-partner proof as a secondary possibility. Validation: H1 conversation or analytics showing the intended audience.
- `deck-radar` is off because the flag was never flipped after the card-search v2 derived-role work, rather than an active quality hold. Validation: PR history and a smoke test of Deck Audit on several Standard decks.
- The waitlist form may or may not still be wanted now that free tools are live. Validation: ask Chris.

Open questions:

- Who is the primary show-off audience: competitive players, technical partners, or both?
- Is Deck Identity Radar intentionally held back from production, or is the flag stale?
- Should the home page keep the waitlist/email capture, or drop it in favor of live tools?
- Should `/showcase` expose any part of the engine publicly, and what internal details must stay hidden?

Missing evidence: no site analytics or usage data were queried, and the owner-authenticated view of `/showcase` was not verified.

## Selection

Selected by Chris on 2026-12-19: candidate 1, "Rebuild the public homepage around what actually ships."
