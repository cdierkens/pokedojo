---
title: Bringing current PokeDojo features up to date and tested
status: active
date: 2026-12-20
---

# Bringing current PokeDojo features up to date and tested

## Goal and constraints

Chris wants discovery scoped to bringing current features up to date, ensuring they are tested and working to a high standard.

Constraints from the repo and accepted decisions:

- Work follows the SDLC in `docs/sdlc.md`: discovery, then spec, plan, tickets, and implementation. This artifact ranks candidates only; it does not write specs, plans, issues, or code.
- Existing product surfaces and domain language come from `CONTEXT.md`. Dojo is paid and future; current scope is the live and built surfaces (Toolbelt, Workshop, Academy, Articles, Newsletter, ops pipeline).
- Active in-flight work is excluded from ranking: newsletter publishing and archive issues #530, #531, #532, with spec and plan dated 2026-12-20 and the `feat/newsletter-published-visibility` worktree carrying uncommitted changes.
- Prior discovery `docs/discoveries/2026-12-19-show-off-ready-site.md` is active and selected candidate 1 (homepage refresh), which shipped in #527 and #529. Its unselected candidates stay related work, not duplicates of this review unless noted.
- Worktree rule from `AGENTS.md` applies: implementation would happen in an isolated worktree off `origin/main`.

## Signals observed

- Baseline is green on `main` at `fe44f4ce`: latest CI run `50587938193` (2026-12-20T05:50:15Z) succeeded for Type Check, Lint, Unit Tests, E2E Tests, Set Catalog Drift, Deploy Ingest, and Deploy Web. Local `pnpm typecheck` succeeded across 11 tasks; `pnpm test` replayed 10 cached tasks (web reported 68 test files and 592 tests).
- The repo has 376 test files across packages: `apps/web` 77, `apps/ingest` 120, `packages/db` 42, `packages/email` 4, `packages/ingest-framework` 8, `packages/logic` 84, `packages/types` 15, `packages/ui` 26. `scripts` has 0.
- Live production checks via curl on 2026-12-20: `/`, `/toolbelt`, `/toolbelt/card-search`, `/toolbelt/deck-check`, `/toolbelt/workshop`, `/newsletter` return 200. `/toolbelt/deck-audit`, `/dojo`, `/gyms`, and `/showcase` return 404.
- Live `https://pokedojo.pro/sitemap.xml` still lists `/dojo`, `/gyms`, and `/toolbelt/deck-audit`; it omits `/toolbelt/card-search` and `/toolbelt/workshop`. Live `https://pokedojo.pro/llms.txt` lists Dojo, Gyms, and Deck Audit; it omits Card Search and Workshop. The same route list is in `apps/web/app/routes/sitemap[.]xml.ts` and `apps/web/app/routes/llms[.]txt.ts`.
- GitHub scan (authenticated `gh`): 34 open issues and 1 open PR (#520, draft spec `playability contexts for live vs in-person`). Relevant open issues include #511 (ready-for-agent parser bug), #493 (email sign-in link completed twice), #496 (E2E flake follow-ups), #440 (Deck Audit consistency-setup axis), #327 (watermark on failed run), #111/#114/#113/#110 (design/content/nav), #115 (Storybook), #12 (Deck Health Auditor PRD), #234/#231 (newsletter/Gemini), #205 (per-source queues), #530-#532 (in-flight newsletter).
- Decklist parser evidence: `packages/logic/src/decklist/parser.ts:31` defines `CARD_LINE_RE` with set code `([A-Z][A-Za-z0-9]+)`. Running `parseDecklist("Pokémon: 5\n4 Exeggcute 30C 1\n1 Ultra Ball SVI 196")` through `tsx` returned one entry (`Ultra Ball`, SVI 196), `declaredCount: 5`, and `computedTotal: 1`. The `30C` line was silently dropped. `packages/logic/src/decklist/parser.test.ts` has no `30C` or digit-leading set-code test. Issue #511 documents the same reproduction and notes `@dierkens.dev/ptcg-decklist-tools` already accepts digit-leading set codes.
- Ops CLI evidence: `scripts/package.json` declares only `typecheck` and `lint`; `find scripts -name '*.test.ts'` returns 0. `scripts/cli.ts` registers 11 command groups (`audit-kata`, `battle-logs`, `cards`, `clear-stale`, `meta`, `prune-retired-sets`, `set-catalog`, `status`, `tracker-sync`, `transcripts`, `trigger`) plus `scripts/send-newsletter.mts`. Root `pnpm test` runs `turbo test`, and turbo skips packages without a `test` script.
- Web route test coverage evidence: route modules imported by test files are limited to home (`_index`), card detail, account, showcase, newsletter unsubscribe, workshop, tracker-sync, and dojo lock boundary. `toolbelt.card-search.tsx`, `toolbelt.deck-check.tsx`, `toolbelt.deck-audit.tsx`, `toolbelt._index.tsx`, `sitemap[.]xml.ts`, and `llms[.]txt.ts` have 0 test references. Feature tests under `apps/web/app/features/card-search` cover only `facet-params.test.ts` and `facet-chips.test.ts`; `apps/web/app/features/deck-audit` has only `audit-program.test.ts`. Deck Check's parsing and legality resolution live in the route file with no test. Playwright has 7 spec files (account, articles, brand, glossary, scenario-player, tracker-sync, workshop) covering 23 test cases; there are no specs for Card Search, Deck Check, Deck Audit, Newsletter, or Dojo. No coverage configuration or threshold exists in project vitest configs or scripts; grep for coverage finds only `vendor/`.
- Auth evidence: `apps/web/app/features/auth/AccountMenu.tsx:16` and `apps/web/app/routes/account.tsx:15` both call `useAuth()`. `apps/web/app/features/auth/useAuth.ts:103-141` runs an email-link completion effect per hook instance. Issue #493 describes the second completion showing a stale "Sign-in failed" message; `apps/web/tests/e2e/tracker-sync.spec.ts` works around it with a navigation retry loop.
- E2E follow-up issue #496 still matches current code: `apps/web/vite.config.ts` sets `optimizeDeps.entries` to all `app/routes/**/*.tsx` without a server-package exclude; `.github/workflows/ci.yml:136` runs the content E2E job with `--client-only`; `apps/web/app/features/auth/session-sync.client.ts` reads the full failed `response.text()` before failing.
- Gyms evidence: `apps/web/app/routes/gyms._index.tsx` loader returns a hardcoded `card-chain` gym behind `requireFlag("dojo", request)`. `apps/web/app/routes/dojo._index.tsx` already reads belts and progress through `DojoQueries` from Firestore. The `dojo` flag defaults to off (`apps/web/app/lib/feature-flags.server.ts`), so `/dojo` and `/gyms` are 404 in production.
- Docs drift evidence: `docs/INDEX.md:94` says E2E Tests in CI is partial due to emulator reliability issues, while the latest CI run passed E2E Tests. `docs/INDEX.md:60` and line 215 call out the Gyms mock. `docs/agents/README.md:26` still names React Router 7.15.1 while `pnpm-lock.yaml` resolves `react-router@8.3.1`. `docs/agents/version-baseline.md` says generated 2026-08-30 and lists `lucide-react` 0.473.0 while the workspace catalog is `^0.577.0` and the lock resolves 0.577.0; it lists `@types/node` 22.19.19 while the catalog is `^24.0.0` and the lock resolves 24.12.4.
- #327 is already fixed in code by commit `2d1309d6` (`fix(ingest): keep transformer watermark on failed run (#328)`), which added `apps/ingest/src/transform/__tests__/transformer-runner.test.ts`; the issue remains open.
- #440 is still accurate: `packages/logic/src/deck-audit/derive-roles.ts:14-30` `VERB_TO_AXIS` has no mapping to `consistency-setup`, so that axis receives no roles.
- Storybook already exists (`packages/ui/.storybook`, `apps/web/.storybook`, 28 story files), while issue #115 remains open.
- Draft specs not in implementation: `docs/specs/2026-12-20-site-identity-assets.md` (status draft) and `docs/specs/2026-09-20-online-decklists-and-profiler-fix.md` / `docs/specs/2026-09-29-play-decklist-quality-filter.md` (approved design, awaiting plan).

## Pattern matching

Product category and user job: a free competitive Pokémon TCG reference, tool, and training site whose live tools and data must stay current for the newest set, match their public links, and be tested enough to trust.

Four public sites were fetched on 2026-12-20 and selected for their role: one data leader (Limitless), one direct log-analysis peer (Training Court), one multi-product tool hub (PTCG Tools), and one long-running free content hub (JustInBasil). Only public landing pages were audited; individual deck, tournament, login, help, and about pages were not.

### Limitless TCG

URL: https://limitlesstcg.com/ (accessed 2026-12-20)

- **Table stakes:** Live top-deck ranking with percentages and featured decklists, current format label, dated recent and upcoming tournaments with player counts, and a Tools menu that names each utility directly.
- **What works well:** The current format and provenance are visible immediately; every listed tool is one click away; data shows dates and sample sizes.
- **Gaps here:** PokeDojo's sitemap and `llms.txt` point at three routes that return 404 in production and omit two live tools. The decklist parser drops the newest set code `30C`, so current-set decks are silently incomplete for Workshop, Deck Check, and Deck Audit.
- **Do not copy:** Patreon/ad prompts and multi-product sprawl (One Piece, Pocket, VGC); PokeDojo does not need tournament database breadth.
- **Differentiation:** PokeDojo pairs a personal Workshop and parsed logs with function-based card search, deck audit, and guided Academy chapters.

### Training Court

URL: https://trainingcourt.app/ (accessed 2026-12-20)

- **Table stakes:** A direct headline ("Paste a battle log. See every turn."), a sample turn-by-turn and prize map before signup, tournament run tracking, app store links, and valid Organization JSON-LD.
- **What works well:** The page shows sample output and the job in plain words; the free-first entry path lowers commitment; structured data is present and consistent.
- **Gaps here:** PokeDojo's public site has no parser sample on the landing page, and the email-link sign-in used to enter the signed-in Workshop flow can complete twice on `/account` (#493). PokeDojo also has no route-level or E2E coverage for its two flagship Toolbelt tools.
- **Do not copy:** Mobile and desktop download-first packaging and a login-first primary call to action.
- **Differentiation:** PokeDojo connects log analysis to card search, deck audit, and written strategy guides in one account workspace.

### PTCG Tools

URL: https://ptcgtools.com/ (accessed 2026-12-20)

- **Table stakes:** A family hub that names each product with status ("Live", "New"), a one-line job description, an open link, and an explanation of how data flows between tools.
- **What works well:** It is obvious which surfaces work and how they connect; every product card points at a live destination.
- **Gaps here:** PokeDojo's machine-readable indexes list non-live routes (`/dojo`, `/gyms`, `/toolbelt/deck-audit`) and omit live ones; `docs/INDEX.md` also disagrees with current CI state and feature status in places.
- **Do not copy:** Unrelated products (VPN, AI arena) and status-badge noise across a large catalog.
- **Differentiation:** PokeDojo has one shared data model and one learning path instead of separate sub-sites.

### JustInBasil's Pokémon TCG Resources

URL: https://justinbasil.com/ (accessed 2026-12-20)

- **Table stakes:** A dated freshness note ("December 17th, 2026: Prize Pack Series 10 added to What's Next page"), job-based groups (What to Play, What's Next, Rotation, Deck Building, Other Tools), and dated recent videos.
- **What works well:** Freshness is explicit; navigation is organized by what a player wants to do; current set names and products are up to date.
- **Gaps here:** PokeDojo's agent and project docs carry stale version and status facts, and its live tool coverage is uneven compared with the breadth of the repo's test suite.
- **Do not copy:** Repeated mega-nav dropdown lists and video-first content drift.
- **Differentiation:** PokeDojo offers interactive tools, a Workshop, and structured training chapters instead of static guides alone.

### Synthesis

Table stakes across comparables: current-set handling, accurate links to every live tool, honest status/freshness signals, visible sample output, and coverage of the main user flows. PokeDojo's differentiation is the connected free Toolbelt plus Workshop and Academy. The main pattern-matching gaps are not missing product ideas; they are currency and trust gaps in existing features: a newest-set parser loss, stale public indexes and docs, and untested live-tool and ops surfaces.

## Candidates

### 1. Parse digit-leading set codes and fail loudly on unparsed decklist lines (#511)

- **Outcome:** Decklists using the newest set, such as `4 Exeggcute 30C 1`, parse, save, version, check, and audit correctly. Unrecognized card lines surface as errors instead of silently vanishing.
- **Evidence:** `packages/logic/src/decklist/parser.ts:31` requires the set code to start with `[A-Z]`. A local `tsx` repro of `Pokémon: 5\n4 Exeggcute 30C 1\n1 Ultra Ball SVI 196` returned only the Ultra Ball entry with `declaredCount: 5` and `computedTotal: 1`. `packages/logic/src/decklist/parser.test.ts` has no `30C` case. Open issue #511 is ready-for-agent and states `@dierkens.dev/ptcg-decklist-tools` already accepts digit-leading set codes.
- **Impact:** high. This is silent data loss in the core decklist path for a current set; it affects Workshop save/version, Deck Check, and Deck Audit.
- **Confidence:** high. The failure is deterministic and reproducible from source.
- **Effort:** small to medium. Change the parser grammar in `packages/logic`, surface unparsed lines through the parse contract, add parser tests, and verify save/version callers preserve the line.
- **Risk:** medium. Treating unparsed lines as errors changes behavior for every caller and for already-saved malformed input; blank lines, comments, and unknown headers need clear handling.
- **Reversibility:** reversible.
- **Unknowns:** whether `30C` is the only digit-leading live code; whether unparsed lines should fail in the parser or be reported by callers; the exact error shape to expose.
- **What would change the ranking:** evidence of more affected set codes or production reports of dropped cards raises it further; an API constraint that requires tolerant parsing lowers effort confidence.

### 2. Add route-level tests and E2E smoke coverage for the live Toolbelt tools

- **Outcome:** Card Search, Deck Check, the Toolbelt index, and Deck Audit (when `deck-radar` is enabled) have loader, action, and render tests plus at least one Playwright smoke flow each. Coverage reporting is configured so missing tests are visible. Regressions in these live tools are caught before deploy.
- **Evidence:** `apps/web/app/routes/toolbelt.card-search.tsx`, `toolbelt.deck-check.tsx`, `toolbelt.deck-audit.tsx`, and `toolbelt._index.tsx` are referenced by 0 test files. `apps/web/app/features/card-search` has only tests for `facet-params` and `facet-chips`; `apps/web/app/features/deck-audit` has only `audit-program.test.ts`. Deck Check's action and Card Search's loader redirect/count-only paths live in the route modules. The 7 Playwright specs cover account, articles, brand, glossary, scenario-player, tracker-sync, and workshop only. No coverage config or threshold exists outside `vendor/`. Live `/toolbelt/card-search` and `/toolbelt/deck-check` return 200; `/toolbelt/deck-audit` returns 404 because the flag is off.
- **Impact:** high. These are the primary free tools; their loaders and actions can break while the current suite stays green.
- **Confidence:** high. Route and test inventories plus live checks agree.
- **Effort:** medium. Route tests need Effect layers for `CardFunctionSearch`, `CardRepository`, and related services; E2E needs seeded fixtures and flag handling.
- **Risk:** low. Tests only; E2E additions can flake if data or fixtures are not controlled.
- **Reversibility:** reversible.
- **Unknowns:** whether Card Search E2E should use a facet-only seeded query or the Gemini-backed free-text parse; whether Deck Audit should be tested with the flag flipped in dev; whether coverage thresholds are wanted now.
- **What would change the ranking:** needing a production LLM call or unavailable data for Card Search E2E moves effort up; adding a test seam in the route modules moves it toward large.

### 3. Give the `pnpm ops` CLI a test suite and run it in CI

- **Outcome:** `@pokedojo/scripts` has a test runner, tests for its command surface (especially mutating and destructive commands), and participates in `pnpm test`. Command parsing, preflight checks, argument handling, and dry-run versus apply behavior are verified before production use.
- **Evidence:** `scripts/package.json` has only `typecheck` and `lint`; `find scripts -name '*.test.ts'` returns 0. `scripts/cli.ts` registers 11 command groups plus `scripts/send-newsletter.mts`. Root `package.json` `test` runs `turbo test`, and `scripts` has no test task. The active newsletter plan already adds `scripts/commands/newsletter.test.ts` and a `scripts` test setup for the new commands, showing the gap is being addressed only for new work.
- **Impact:** high. The ops CLI controls production data operations (stale cleanup, retired sets, tracker backfill, triggers, catalog checks, newsletter send).
- **Confidence:** high. Manifest and file inventory are direct.
- **Effort:** medium. Add a test runner and dependencies, extract or inject Effect layers for Firestore and BigQuery, and write tests for command behavior and no-write failure paths.
- **Risk:** low. Tests do not change runtime behavior, though making modules testable may touch command wiring.
- **Reversibility:** reversible.
- **Unknowns:** preferred runner (vitest matching the rest of the repo versus `node:test`); whether existing commands are thin enough that only pure argument/preflight tests are useful first; how much overlap the active newsletter test harness will provide.
- **What would change the ranking:** if the newsletter worktree lands a reusable `scripts` test harness first, this becomes an extension and gets cheaper; if most command logic already lives in tested `packages/db` and `packages/logic` modules, impact drops.

### 4. Fix duplicate email-link sign-in completion on `/account` (#493)

- **Outcome:** Opening an email sign-in link completes authentication once, shows no stale "Sign-in failed" message, and is covered by a test with both the header and `/account` mounted. The E2E workaround can be removed.
- **Evidence:** `apps/web/app/features/auth/AccountMenu.tsx:16` and `apps/web/app/routes/account.tsx:15` both call `useAuth()`. `apps/web/app/features/auth/useAuth.ts:103-141` runs the email-link effect per hook instance. Open issue #493 describes the duplicate completion and stale failure; `apps/web/tests/e2e/tracker-sync.spec.ts` retries `/account/tracker` navigation to work around it.
- **Impact:** medium. Email sign-in is a primary account flow and the failure message undermines trust even when the sign-in succeeds.
- **Confidence:** high. Code paths and the issue agree; the failure was not re-run in a browser during this discovery.
- **Effort:** small. Centralize completion ownership (shared in-flight promise or single app-level handler), add a unit test for two consumers, and simplify the E2E wait.
- **Risk:** low. The change is localized to auth UI logic; keep guest-upgrade behavior intact.
- **Reversibility:** reversible.
- **Unknowns:** whether other routes can mount the header and a page-level `useAuth` consumer together; whether `useAuth` should own the dedupe so future consumers are safe.
- **What would change the ranking:** evidence that a newer change already deduped this path; a plan to replace email-link auth with OAuth.

### 5. Bring sitemap, `llms.txt`, and project docs in line with shipped routes and versions

- **Outcome:** Sitemap and `llms.txt` list live routes, including `/toolbelt/card-search` and `/toolbelt/workshop`, and do not advertise 404 routes (unless flag-aware and still published only when enabled). `docs/INDEX.md`, agent docs, and `version-baseline.md` state current status and versions. Content cross-linking stays under #113.
- **Evidence:** `apps/web/app/routes/sitemap[.]xml.ts` lists `/dojo`, `/gyms`, and `/toolbelt/deck-audit` and omits card-search and workshop. `apps/web/app/routes/llms[.]txt.ts` lists Dojo, Gyms, and Deck Audit and omits Card Search and Workshop. Live curl on 2026-12-20 confirms the sitemap/llms output, 404 for the three dead routes, and 200 for card-search and workshop. `docs/INDEX.md:94` calls E2E CI partial while CI run `50587938193` passed E2E Tests. `docs/agents/README.md:26` says React Router 7.15.1 while the lock resolves 8.3.1. `docs/agents/version-baseline.md` has stale entries (lucide-react 0.473.0 vs 0.577.0; @types/node 22.19.19 vs 24.x catalog). Prior active discovery `2026-12-19-show-off-ready-site.md` candidate 3 covered the same sitemap/llms item and was not selected.
- **Impact:** medium. Crawlers and AI readers get dead links and miss live tools; agents acting on stale version docs can write wrong code.
- **Confidence:** high. Live responses and source files agree.
- **Effort:** small. Edit two route generators, add a route-list test, and refresh the affected docs and version baseline.
- **Risk:** low. Documentation and discovery plumbing only; keep Dojo/Gyms out until the flag is enabled, or generate them flag-aware.
- **Reversibility:** reversible.
- **Unknowns:** whether Dojo and Gyms are about to be enabled; whether `version-baseline.md` should be regenerated or retired in favor of the lockfile; whether content cross-links wait for #113.
- **What would change the ranking:** an imminent Dojo launch raises it (keep those routes and gate them); analytics showing near-zero search/AI traffic lowers it. Coordinate with the active 2026-12-19 discovery before selecting this item.

## Ranking

1. **Parse digit-leading set codes and fail loudly (#511):** highest confidence and impact because it is verified silent data loss on the newest set, with a small fix and an issue ready for an agent.
2. **Route and E2E coverage for the live Toolbelt tools:** directly answers "tested to a high standard" for the flagship free tools, with high impact and low risk, though it needs Effect-layer mocks and E2E fixtures.
3. **Test suite for the `pnpm ops` CLI:** high impact for production operations because the package has zero tests and controls mutating commands; medium effort and already adjacent to in-flight newsletter work.
4. **Fix duplicate email-link sign-in completion (#493):** a small, localized, verified user-facing bug with clear acceptance criteria.
5. **Bring sitemap, `llms.txt`, and docs in line with reality:** small and safe currency cleanup with real SEO and agent-accuracy value, but lower direct user impact and overlaps an unselected item from the active show-off discovery.

## Duplicates and already-solved work

- `docs/discoveries/2026-12-19-show-off-ready-site.md` is active and selected its candidate 1 (homepage refresh), shipped in #527 and #529. Candidate 5 here overlaps its unselected candidate 3 (sitemap/llms/content links). Candidate 2 here overlaps the need for tool-level polish but is scoped to tests, not flow redesign.
- In-flight newsletter work: open issues #530, #531, #532, active spec `docs/specs/2026-12-20-newsletter-publishing-and-archive.md`, active plan `docs/plans/2026-12-20-newsletter-publishing-and-archive.md`, and the `feat/newsletter-published-visibility` worktree with uncommitted changes. Excluded from candidates. The plan adds scripts tests for newsletter commands, which candidate 3 should build on or complement.
- #327 is already fixed by commit `2d1309d6` (#328) and has a test in `apps/ingest/src/transform/__tests__/transformer-runner.test.ts`; the open issue is stale and can be closed outside discovery.
- #440 is still open and code confirms `VERB_TO_AXIS` has no `consistency-setup` mapping (`packages/logic/src/deck-audit/derive-roles.ts:14-30`). It is related to Deck Audit and the prior discovery's unselected candidate 4; kept as an alternative rather than ranked because `deck-radar` is off in production.
- #496 is open with three concrete E2E follow-ups that match current code; kept as an alternative that can fold into candidate 2 if that focus is chosen.
- #113 (internal cross-linking) is a broader open issue; candidate 5 only proposes fixing the machine-readable route lists and stale docs, not building the linking system.
- #115 (Storybook setup) appears largely implemented already (`packages/ui/.storybook`, `apps/web/.storybook`, 28 stories) and is likely stale tracker state.
- Gyms hardcoded index: `gyms._index.tsx` returns static data behind the `dojo` flag, while dojo routes already query Firestore. This is related to #111 and the future Dojo scope, so it is not a current-feature candidate.
- #520 is an open draft spec PR for playability contexts, not implemented code.
- `docs/specs/2026-12-20-site-identity-assets.md` is a draft spec pending a plan; not part of current feature hardening.
- Issue scan ran through `gh` (authenticated as `cdierkens`); all 34 open issues and the single open PR were reviewed.

## Alternatives and non-goals

- **#496 E2E follow-ups:** Vite server-package prebundle, content E2E auth mismatch, and session-sync error body. Good adjacent cleanup if candidate 2 is selected; not ranked separately to keep candidates discrete.
- **#440 Deck Audit consistency-setup axis:** real defect in a built (flag-off) feature; needs an evidence-backed domain rule and spec update before implementation.
- **Gyms Firestore wiring (#111) and content cross-linking (#113):** larger product/design or content-system work, not current-feature hardening.
- **Newsletter publishing and archive (#530-#532):** already in progress in an active worktree.
- **Site identity assets draft spec:** pending plan; not existing feature maintenance.
- **Dependency upgrades or Renovate branches:** no drift proven in this pass beyond stale baseline documentation; package lock is current.
- **More content, scenarios, or sources:** volume work, not quality of current features.
- **Analytics/paywall/subscription:** explicitly post-launch or out of scope.

## Assumptions and open questions

Assumptions:

- "Current features" means built or live public and ops surfaces, not new Dojo/paid features or volume expansion. Impact: medium. Validation: H1 selection conversation.
- The latest green CI run on `main` at `fe44f4ce` represents the baseline; local cached task results matched it. Impact: low. Validation: CI logs if a fresh run is needed.
- The uncommitted newsletter worktree is live user work and should not be touched or duplicated. Impact: medium. Validation: H1 or worktree owner confirmation.
- Four public landing pages provide enough pattern-matching evidence for currency and quality expectations. Impact: low. Validation: broader page audit if desired.

Open questions:

- Which candidate should H1 select? (pending selection)
- For candidate 2, should Card Search E2E use a seeded facet query or exercise Gemini-backed free-text parsing?
- For candidate 1, should unparsed lines fail the parse for every caller, or return warnings alongside parsed entries?
- For candidate 3, should scripts tests land before or after the active newsletter test harness merges?
- Is `deck-radar` intended to ship soon, which would raise #440 and Deck Audit test coverage?
- Are `/dojo` and `/gyms` expected to leave flag-off status soon, which changes sitemap handling?

## Selection

Selected by Chris on 2026-12-20: candidate 1, "Parse digit-leading set codes and fail loudly on unparsed decklist lines (#511)."
