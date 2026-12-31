---
title: "Next work after going public: release protection, abuse limits, and public-repo CI"
status: active
date: 2026-12-30
---

# Next work after going public: release protection, abuse limits, and public-repo CI

## Goal and constraints

Open-ended discovery after the repository became public and after the 2026-12-29 audit and release-notes work landed. The product category is a free competitive Pokémon TCG prep site where a player can learn a skill, use a tool, review games, and keep up with the meta. The user job is to trust the tools enough to use them repeatedly: the public site should be safe to share, first use should show what each tool produces, and the public repository and release pipeline should not expose credentials or break for outside contributors.

Baseline and constraints:

- `origin/main` is `2952e34ac511a73bc79ac40063055bd829ec1c88` (clean read baseline). The local checkout is on `main` with pre-existing uncommitted files (`packages/logic/src/set-catalog/catalog.generated.ts` and untracked scratch/discovery/report files); this discovery read committed files or live sources and wrote no code.
- The repository is now public (`gh repo view` on 2026-12-30: `isPrivate: false`, 0 forks, 0 stars). It has 306 remote branches, 54 unique remote tags (65 refs including peeled annotated-tag lines), 0 open Action artifacts, and no repository rulesets.
- The 2026-12-29 audit findings are being handled by assigned tickets #621 through #625 (#621 is `stage:review`; #622 through #625 are `stage:plan`). #587, #594, and #595 are also open and assigned. #113 is open, unassigned, and Ready from the 2026-12-23 discovery selection. These are existing in-flight or selected workstreams, not new candidates.
- Open PRs include #604 and #602 against `main` (both `CONFLICTING`/`DIRTY` against base `7b306101`), #552 against `main` (`CONFLICTING`/`DIRTY`), #560 and #561 stacked on #552's branch `test/ops-cli-remaining-commands` (`MERGEABLE`/`CLEAN`, no checks because their base is not `main`), #563 and #564 against `main` (`MERGEABLE`/`CLEAN`, green checks), and draft #520 against `main` (`MERGEABLE`/`CLEAN`, green checks). They remain in review and are not re-ranked here.
- The free product surfaces are Academy, Articles, Newsletter, Release notes, Toolbelt, Deck Check, Card Search, and Workshop. Production flags default `academy`, `card-search`, and `tracker-sync` on; `dojo` and `deck-radar` default off (`apps/web/app/lib/feature-flags.server.ts:5-11`).
- Card Search is the only remaining public path that invokes Gemini or Vertex. Builder search no longer carries Function mode (`apps/web/app/routes/api.card-search.ts:1-110` accepts only `mode=cards`), while `/toolbelt/card-search` still calls `CardFunctionSearch` directly (`apps/web/app/routes/toolbelt.card-search.tsx:28-74`).
- Pattern matching used public pages only on 2026-12-30. No logins, form submissions, or dynamic widgets were operated. PokemonCard.io returned a Cloudflare 403 to curl and was excluded; four accessible comparables were audited.

## Signals observed

- **Public repository metadata and history.** Repo description, homepage, topics, and license are empty; README is 38 lines and has no setup, test, or license section (`README.md:1-38`; `gh api /repos/cdierkens/pokedojo`). Earlier audits `docs/audits/2026-12-27-pokedojo.md` and `docs/audits/2026-12-29-pokedojo.md` record the tracked browser-context finding and its removal, and CI runs `pnpm ops scan-contexts` in the lint job (`.github/workflows/ci.yml:52`). A fresh 2026-12-30 scan was run in this session but has no saved report in the repository, so it is not used as evidence here and fresh secret-scanning verification stays open.
- **Production release and repo settings.** `gh api /repos/cdierkens/pokedojo/rulesets` returns `[]`; `gh api .../environments` returns only `copilot`, with no `production` environment; branch protection on `main` requires only `Success`. `.github/workflows/release.yml:3-6` triggers on `v*` tag pushes, checks out the tagged commit, runs typecheck/lint/unit tests (`:13-52`), then `deploy-web` (`:54-84`) uses `vars.WIF_PROVIDER`, `vars.WIF_SERVICE_ACCOUNT`, and public Firebase variables to deploy `pokedojo-web-prod` without an `environment:` declaration or repository secret. `.github/workflows/ci.yml:8-19,176-292` keeps a `workflow_dispatch` `deploy_target` input; `deploy-infra` uses WIF plus `secrets.PULUMI_CONFIG_PASSPHRASE` for the dev Pulumi stack, while `deploy-web` and `deploy-ingest` use WIF to update `pokedojo-web-dev` and `pokedojo-ingest`. Tag pushes and workflow dispatch require repository write access.
- **Public PR CI depends on repository secrets.** `.github/workflows/ci.yml:6-7` runs on `pull_request`; `set-catalog-check` decodes `secrets.FIRESTORE_SERVICE_ACCOUNT_KEY_B64` at lines 83-92, and `e2e-test` decodes the same secret and seeds real dev Firestore at lines 110-146. On a public repository, GitHub does not pass repository secrets to workflows triggered by pull requests from forks. There are no forks yet, so no fork PR has failed in practice. This is separate from the production release tag path.
- **Release command and docs mismatch.** Issue #591 is open: `scripts/release.sh:7-29` picks a tag from local git state or accepts `vX.Y.Z`, then tags current `HEAD` and pushes it; `docs/agents/release.md:29-34` tells operators to tag an explicit merged `<main-sha>`. #591 overlaps PR #604's `release.sh` changes and any tag ruleset or release verification in candidate 1.
- **Stale Actions PRs.** `gh pr view 604` and `gh pr view 602` both report `baseRefOid` `7b306101`, `mergeable: CONFLICTING`, `mergeStateStatus: DIRTY`, and last update 2026-12-27. Their old checks are green. PR #604 adds a main-defined release gate, moves content E2E to main, and moves catalog drift to a scheduled workflow, but it carries unresolved review findings and still contains relevant public-repo hardening. PR #602 is the cost-only split with no remaining unique hardening, and its minute savings are now less urgent because public repository Actions minutes are free. PR #552 is also `CONFLICTING`/`DIRTY` against `main`; its stacked #560/#561 have no checks because their base is not `main`.
- **Health snapshot from `pnpm ops status` on 2026-12-30.** 16 sources healthy, 0 failing, 0 stale, 1 zero-output (`tcgplayer-articles`), last output 7 days ago; 0 running. `card-function-indexer` legal 3244, classified +0, embedded +0, unclassified 0, zero-entry 2010, low-confidence 5. The zero-output source is already adjacent to open #594 (`fix(ingest): resolve remaining zero-output sources`).
- **Live public smoke checks on 2026-12-30.** All returned 200: `/`, `/academy`, `/articles`, `/newsletter`, `/release-notes`, `/toolbelt`, `/toolbelt/card-search`, `/toolbelt/deck-check`, `/toolbelt/workshop`, `/sitemap.xml`, `/llms.txt`, `/privacy`. `/release-notes` shows published notes through v0.22.0 and `/newsletter` shows 29 issues from May through December 2026, with 2026-12-24 the latest. `pnpm ops release-notes list` shows 16 published entries.
- **First-run states on the two free query tools.** `/toolbelt/card-search` renders only the form until a query or facet exists; the loader returns an empty response at `apps/web/app/routes/toolbelt.card-search.tsx:36-47`, and the only example text is the input placeholder at line 210. `/toolbelt/deck-check` renders a sample deck only in the textarea placeholder at `apps/web/app/routes/toolbelt.deck-check.tsx:200` and shows “Paste a deck export and hit check to see results here.” at lines 301-305. Live HTML confirms both pages show no rendered example output.
- **Public semantic search cost.** `/toolbelt/card-search` checks only the `card-search` flag (`apps/web/app/routes/toolbelt.card-search.tsx:28-74`). A non-empty free-text query or facet calls `CardFunctionSearch`; `packages/db/src/queries/card-function-search-live.ts:161-183` caches parser and embedding results per process with a 1000-entry FIFO, and `:199-233` calls `parser.parse` (Gemini) and `vertex.embedText` on a miss. There is no auth check, request rate limit, quota, `429`, or `Retry-After` on this route. The repo already uses `consumeRate` with a 120/hour window and `429 Retry-After` for tracker sync (`apps/web/app/features/tracker-sync/receive-battle-log.ts:109-124`, `apps/web/app/features/tracker-sync/receive-response.ts:13-20`). The 2026-12-24 discovery explicitly left Card Search rate limiting for its own ticket (`docs/discoveries/2026-12-24-deck-builder-search.md`).
- **Content E2E auth coverage.** CI runs the content project with `--client-only` (`.github/workflows/ci.yml:141`), and `scripts/with-firebase-emulators.sh:7-10,84-91` leaves the server on real dev Auth while the browser uses the Auth emulator. Issue #496 records that every session exchange returns 401 and only logs a warning, so the content project only covers guest flows. `apps/web/playwright.config.ts:9-20` restricts the content project to non-workshop/tracker specs, and `apps/web/tests/e2e/account.spec.ts:4,20,31` contains only guest assertions; `scenario-player.spec.ts` has no signed-in or session assertion.
- **Recent shipped work.** Since the 2026-12-23/24 discoveries: #592 streamlined builder search, #596/#599 resolved source output policies, #589/#601 glossary cleanup/search, #597 builder layout, #606 and #613-#629 added the 2026-12-29 audit, browser-context removal, flag/CSP/body-cap fixes, release notes, and docs follow-ups. The latest `Release (Production)` run for `v0.22.0` succeeded on 2026-12-31, and latest main CI runs are green except concurrency cancellations.
- **Existing selected or in-flight work.** #113 (content-to-Toolbelt links) remains Ready and unassigned from the 2026-12-23 selection; `/academy` and `/articles` pages still have no links to Toolbelt routes and Toolbelt route files have no `/academy` or `/articles` links (`git grep` zero matches). #587 (builder search), #594 (zero-output ingest), #595 (builder layout), #621-#625 (audit fixes) are assigned. #605 (release tag ruleset, production environment, credential scoping) is open, unassigned, and labeled `ready-for-human`, `priority:P1`, `area:infra`.

## Pattern matching

Product category and user job: a free competitive Pokémon TCG prep site where a player can learn a skill, apply it with a tool, review their own games, and keep up with the meta. Trust comes from live data, clear output, and safe public surfaces.

Four public comparables were audited on 2026-12-30 from public HTML pages only:

### Limitless TCG

- URL: https://limitlesstcg.com/ (accessed 2026-12-30, HTTP 200)
- Selected as the data and tools leader.
- Observed: Top Decks (TEF-DLR) with percentages and a featured decklist immediately on the home page; recent and upcoming tournaments with player counts; a Tools menu listing Deck Builder, Labs, Proxy Printer, Swiss Calculator, Image Generator, Deck Comparison, DrawCalc, Match Finder, and Tabletop; latest posts with dates; a search box and advanced syntax link.
- What works: the page leads with live data and a named tool hub, so a visitor sees what the site knows before signing up.
- Gaps here: PokeDojo's home page and tool hub show feature descriptions, but Card Search and Deck Check still land empty until a visitor invents a query or pastes a deck. PokeDojo has no public example of tool output before the first action.
- Do not copy: dense ad-supported mega-nav, Patreon prompts, or product sprawl into unrelated games.
- Differentiation: PokeDojo links guides to tools, keeps deck legality and game-log review in the same free workspace, and publishes a weekly newsletter with original analysis.

### Training Court

- URL: https://trainingcourt.app/ (accessed 2026-12-30, HTTP 200)
- Selected as a direct battle-log and tournament-tracking peer.
- Observed: “Share your tournament run, round by round.” followed by a full Louisville Regionals run with round list, deck, result, and record; “Paste a battle log. See every turn.” followed by sample battle log rows, turn-by-turn events, and a prize map; “Log rounds from the venue floor.” and a clear guides/footer.
- What works: a visitor sees the actual output shape, including the prize map, before signing in. The product reads as one clear job.
- Gaps here: PokeDojo's Workshop article shows real screenshots, but the live Card Search and Deck Check pages still show only placeholders until input.
- Do not copy: login-first primary call to action or app-store-first packaging.
- Differentiation: PokeDojo connects log review to a deck lineage, legality check, and card search in one free workspace.

### Full Bench

- URL: https://fullbench.gg/ (accessed 2026-12-30, HTTP 200)
- Selected as an adjacent battle-log tracker with strong first-run proof.
- Observed: automatic capture desktop app plus “Not ready to install? Paste one game and watch it back”; sample replay and personal stats; matchup table; live global numbers (“This week on Full Bench: 1,703 games from 103 players”); free with no ads and no game limit.
- What works: a zero-install try path, visible sample stats and replays, and a clear privacy/safety explanation.
- Gaps here: PokeDojo has tracker sync and a manual paste flow, but no rendered sample output on the Toolbelt pages; its public tracker endpoint also has an unthrottled unknown-token lookup path noted in #496.
- Do not copy: desktop-download-first posture or global stats that are not part of PokeDojo's current data model.
- Differentiation: PokeDojo pairs log review with structured learning content and deck tooling.

### Scryfall API

- URL: https://scryfall.com/docs/api/rate-limits (accessed 2026-12-30, HTTP 200)
- Selected as an adjacent best-in-class reference for public card search.
- Observed: documented hard limits per endpoint, including 2 requests per second for search/named/collection/random and 10 per minute for manifest; documented 429 behavior with 30-second penalties and temporary or permanent bans for continued abuse; explicit cache guidance and daily bulk data files.
- What works: rate limits are a visible product contract, enforced with 429, and paired with cache/download guidance so clients can avoid overages.
- Gaps here: PokeDojo's Card Search page has no visible limit, no 429/Retry-After behavior, and only per-instance caches for Gemini parser and embedding calls. Tracker sync has a per-token limit, but Card Search has none.
- Do not copy: Magic-specific query endpoints or ban-first policy without a grace path; document a reasonable guest limit and explain retry timing instead.
- Differentiation: PokeDojo can rate-limit only the LLM-backed free-text path while leaving literal card search and cached facet counts cheap.

Synthesis: table stakes across comparables are showing the product's output before commitment, organizing by player job, and making the path between learning and doing obvious. PokeDojo now has live surfaces, release notes, health signals, and better honesty around source status. The remaining gaps are public-repo release and CI exposure, abuse limits on the one LLM-backed public route, first-run proof on the tools, and signed-in coverage in the content E2E project.

## Candidates

### 1. Complete production release and deploy protection (#605)

- **Outcome:** Production release and manual deploy paths are protected by a workflow edit plus repository and GCP settings. First patch `.github/workflows/release.yml` (or land #604's equivalent) so the production deploy job declares `environment: production`; without that edit, environment protection does nothing. Then restrict `v*` tag creation, update, and deletion to admins; give the `production` environment required reviewers and a deployment policy; restrict WIF and deploy service accounts to the intended refs and environment; rotate or scope the Firestore service account key used by CI; align the release command and docs with #591 or #604; and exercise one real tag release that pauses for reviewers.
- **Evidence:** Live `gh api /repos/cdierkens/pokedojo/rulesets` returns `[]`; live environments list is `['copilot']`; branch protection requires only `Success`. Production path: `.github/workflows/release.yml:3-6` triggers on `v*` tag pushes; `deploy-web` at `:54-84` checks out the tag, uses `vars.WIF_PROVIDER` and `vars.WIF_SERVICE_ACCOUNT`, and updates `pokedojo-web-prod`, with no `environment:` and no repository secret. It requires repository write access to push a tag. Dev dispatch path: `.github/workflows/ci.yml:8-19` exposes `workflow_dispatch` with `deploy_target`; `deploy-infra` at `:176-221` uses WIF plus `secrets.PULUMI_CONFIG_PASSPHRASE` for the dev Pulumi stack, `deploy-web` at `:223-259` updates `pokedojo-web-dev`, and `deploy-ingest` at `:261-292` updates `pokedojo-ingest`; all require write access to dispatch. PR path: `ci.yml:71-146` uses `secrets.FIRESTORE_SERVICE_ACCOUNT_KEY_B64` for catalog drift and real-dev content E2E, separately from production release credentials. Issue #605 lists the tag ruleset, production environment, WIF review, key rotation, and real tag release checklist, but its claim that `release.yml` already targets a protected `production` environment is stale for current `main`.
- **Impact:** high. Narrows production tag deploy trust and dev dispatch blast radius for write-scoped actors, protects the public repo's release boundary, and removes a stale key from CI. It does not stop anonymous internet users from deploying, because tag pushes and dispatch already require write access; the real threats are compromised or mistaken write access, tag trust, over-broad WIF/service-account permissions, and secret handling.
- **Confidence:** high (uncalibrated) for the live settings and workflow evidence; medium for the exact IAM and credential changes needed without reading the deployed WIF attribute condition or service-account roles.
- **Effort:** medium. Requires the `release.yml` environment edit (or coordinating with #604), repository settings, WIF attribute-condition review, service-account review, key rotation, and one tag release verification. #591 covers the release-script/docs mismatch and must be resolved or coordinated.
- **Risk:** medium. Required reviewers or a WIF branch/ref policy can block legitimate releases; tag restrictions can reject a release command that still pushes from stale local state; rotating the Firestore key can break CI if the secret is not updated in the same window. Keep a rollback and verify one tag release.
- **Reversibility:** mostly reversible for rulesets, environment, and WIF; rotating a leaked or old key is one-way, so coordinate the new secret with the workflows that consume it.
- **Unknowns:** Whether to patch `release.yml` minimally now or land #604's main-defined release gate first; actual WIF attribute condition and deploy service-account roles; whether the Firestore key was exposed to open PRs before the repo became public and must be rotated regardless; who configured and can edit rulesets and environment reviewers; how #591 changes `pnpm release` and `docs/agents/release.md`.
- **What would change the ranking:** If #604 merges and #605 is completed before selection, drop this candidate. If the deployed WIF already restricts claims beyond repository, or the release command is fixed under #591, the remaining scope shrinks. If no write-scoped collaborators exist besides the owner, the risk is lower but least privilege still matters.

### 2. Rate-limit `/toolbelt/card-search` before Gemini and Vertex calls

- **Outcome:** A public Card Search request cannot invoke Gemini or Vertex without a bounded per-session or per-IP quota. Requests over the limit return `429` with `Retry-After`; cached or materialized queries remain cheap; anonymous guests get a workable first query before any rate limit applies; the limit is shared across Cloud Run instances or enforced at the edge.
- **Evidence:** `apps/web/app/routes/toolbelt.card-search.tsx:28-74` calls `CardFunctionSearch` on the loader with no auth, rate, or quota check. `packages/db/src/queries/card-function-search-live.ts:151-183` has only per-process 1000-entry caches for parser and embedding results, and `:199-233` calls `parser.parse` (Gemini) and `vertex.embedText` on a miss. The route is enabled by default (`apps/web/app/lib/feature-flags.server.ts:5-11`) and live `/toolbelt/card-search` returns 200. The 2026-12-24 discovery explicitly deferred Card Search rate limiting to its own ticket (`docs/discoveries/2026-12-24-deck-builder-search.md`). Tracker sync already shows the shared pattern: `consumeRate` 120/hour and `429 Retry-After` (`apps/web/app/features/tracker-sync/receive-battle-log.ts:109-124`, `apps/web/app/features/tracker-sync/receive-response.ts:13-20`). Scryfall documents public search rate limits and 429 behavior (`https://scryfall.com/docs/api/rate-limits`, accessed 2026-12-30).
- **Impact:** high for cost and abuse resistance on a live public LLM-backed endpoint; actual traffic volume is unmeasured.
- **Confidence:** high (uncalibrated) for the code path and missing limit; medium for the right limit identity and threshold because no production traffic or abuse telemetry was available.
- **Effort:** medium. Needs a chosen limiter (Firestore-backed per anonymous session uid and/or IP, in-memory per instance, or Cloud Armor), `429` mapping, tests for first-query allowance and burst behavior, and a decision about `count=1` requests.
- **Risk:** medium. A strict IP limit can block shared networks and school or tournament Wi-Fi; a session-only limit can be bypassed by clearing cookies; multi-instance Cloud Run makes in-memory limits approximate; Gemini failures already degrade to a fallback path.
- **Reversibility:** reversible. The limit constant and key can be tuned or removed without changing search data.
- **Unknowns:** Whether to key on anonymous session uid, IP, or both; what burst and hourly limits are acceptable; whether pre-cookie requests and agents should get a small grace allowance; whether to exempt materialized/cached queries or `count=1`; whether a Firestore limiter or Pulumi/Cloud Armor change is preferred; what analytics or logs can estimate current query volume.
- **What would change the ranking:** Production traffic or Vertex billing showing low usage lowers urgency; an existing edge or Cloud Armor limit not visible in repo would reduce scope; a decision to gate Card Search behind sign-in would replace part of the limiter work but conflict with the anonymous-first model.

### 3. Salvage the fork-safe PR CI subset of #604 and retire #602

- **Outcome:** On the now-public repo, PR CI no longer needs repository secrets: Firestore-backed catalog drift and real-dev content E2E run on main pushes or schedules, and PR E2E is emulator-only. Fork PRs can pass the required `Success` check without secret access. The obsolete cost-only #602 is closed, and #604 is either narrowed to the still-needed public-repo hardening and rebased, or replaced by smaller workflow changes.
- **Evidence:** `.github/workflows/ci.yml:6-7` triggers on `pull_request`; `set-catalog-check` decodes `secrets.FIRESTORE_SERVICE_ACCOUNT_KEY_B64` at lines 83-92; `e2e-test` decodes the same secret and seeds real dev Firestore at lines 110-146. Repository secrets are not passed to `pull_request` workflows from forks on a public repo. The repo is public and has 0 forks (`gh repo view`, 2026-12-30). PR #604 is open with `mergeable: CONFLICTING`, `mergeStateStatus: DIRTY`, head `4fb49e0f`, base `7b306101`; PR #602 has the same base and `DIRTY` status; both last updated 2026-12-27. #604's body describes moving content E2E to main and catalog drift to a schedule, but the old checks predate the current main tip and the branch carries unresolved review findings. Issue #605 covers the repo settings half separately, and #591 covers the `pnpm release`/docs mismatch that overlaps #604's `release.sh` changes.
- **Impact:** medium-high. Fixes a public-repo contribution break before the first outside PR and removes secret reach from PR-triggered workflow code. Also clears two stale Actions PRs that distract from current CI work.
- **Confidence:** high (uncalibrated) for the workflow secret dependency and PR state; medium for whether outside contributions are wanted and how the existing PRs should be salvaged.
- **Effort:** medium. Rebase or rewrite the workflow subset, preserve emulator and catalog coverage on main and schedules, update branch-protection and success-gate expectations, and test with a fork or simulated fork event.
- **Risk:** medium. Workflow trust boundaries are easy to get wrong; moving checks off PRs reduces PR feedback for Firestore-specific failures unless scheduled or main checks stay required; rebasing #604 may reopen its unresolved review findings.
- **Reversibility:** high. Workflow files and branch protection can be reverted; closing stale PRs is visible but recoverable from branches.
- **Unknowns:** Whether outside code contributions are expected at all; whether to rebase #604 or replace it with minimal `paths`/event changes; whether catalog drift and content E2E should be schedule-only or main-push; whether #602 should be closed immediately as superseded; how to test fork behavior without a real fork.
- **What would change the ranking:** If the project never accepts outside PRs and the owner is the only contributor, the fork-PR breakage drops in priority, though removing Firestore secrets from PR-triggered workflows still has security value. If #604 is revived and lands first, this candidate collapses to closing #602.

### 4. Show a rendered example result on Card Search and Deck Check

- **Outcome:** First-time visitors on `/toolbelt/card-search` and `/toolbelt/deck-check` see a clearly labeled example of what the tool produces before entering a query or deck, with a one-click way to load a real example query or sample deck. The example does not invoke Gemini, Vertex, or any paid backend work on page load.
- **Evidence:** `apps/web/app/routes/toolbelt.card-search.tsx:36-47` returns empty results when `q` and facets are absent and line 210 exposes examples only in the input placeholder; live `/toolbelt/card-search` HTML shows no example result. `apps/web/app/routes/toolbelt.deck-check.tsx:200` puts a sample deck in the textarea placeholder and lines 301-305 render “Paste a deck export and hit check to see results here.”; live `/toolbelt/deck-check` HTML shows no example result. Training Court shows sample rounds, a tournament run, a battle log, turn list, and prize map on its public landing page; Full Bench offers “Not ready to install? Paste one game and watch it back” and sample replay/stats. Limitless leads with live decks and tournament data. This was candidate 3 in `docs/discoveries/2026-12-23-next-product-and-reliability.md`, was not selected, and no open issue or PR covers it on 2026-12-30.
- **Impact:** medium-high. Raises first-use confidence on the two free tools that currently look empty and makes the site's learning-to-tool promise visible without asking a visitor to invent an example.
- **Confidence:** high (uncalibrated) for current empty states and comparable patterns; medium for the right example content and placement.
- **Effort:** small to medium. Add a static labeled example or seeded example button, wire a deterministic Deck Check sample, add tests, and follow the primitive-first UI contract. No data-layer change if the sample is static.
- **Risk:** low to medium. A static sample can be mistaken for live results if not labeled; a live example query must avoid LLM cost and may hit cold caches; sample deck data should stay valid across Standard rotations.
- **Reversibility:** high. The example panel can be removed or hidden.
- **Unknowns:** Static illustration versus a live deterministic Deck Check plus a fixed literal Card Search; which query, card, and deck to show; placement above or below the form; whether a sample should link into Academy or Articles; how to avoid confusing example results with real results; whether to reuse the Workshop article screenshots or live components.
- **What would change the ranking:** Analytics showing visitors already search or paste without hesitation lowers it; a design or server-cost constraint forbidding rendered samples raises effort; if #113 links ship first, the two can complement each other but neither replaces the other.

### 5. Make content E2E cover a signed-in session (#496)

- **Outcome:** The content Playwright project can sign in and establish a server session successfully in CI and locally. At least one content-flow test asserts a real session instead of only guest behavior, while content Firestore reads remain on real dev data as intended.
- **Evidence:** `.github/workflows/ci.yml:141` runs content E2E with `--client-only`; `scripts/with-firebase-emulators.sh:7-10,84-91` leaves the server Auth backend on real dev while the browser uses the Auth emulator when `--client-only` is set. Issue #496 body records that every session exchange then returns 401 and only logs a warning, so `scenario-player.spec` only covers the guest path. `apps/web/playwright.config.ts:9-20` keeps workshop and tracker-sync specs out of the content project; `apps/web/tests/e2e/account.spec.ts:4,20,31` has guest-only assertions and `scenario-player.spec.ts` has no sign-in or session assertion. This was candidate 2 in `docs/discoveries/2026-12-23-next-product-and-reliability.md`, was not selected, and #496 remains open.
- **Impact:** medium-high. Auth and session-cookie regressions can pass content E2E green today; the bug is already documented in #496 and touches the public sign-in path.
- **Confidence:** high (uncalibrated) for the configuration and missing signed-in assertion; medium for the exact flow and cleanup needed with real dev Firestore.
- **Effort:** medium. Set `FIREBASE_AUTH_EMULATOR_HOST` for the content server while keeping Firestore on real dev, add a signed-in content assertion, and verify emulator/real-dev isolation and cleanup.
- **Risk:** medium. Mixing emulated Auth with real dev Firestore can create or read dev data under emulated users; tests must scope and clean up; changing CI auth wiring can break the existing guest content tests.
- **Reversibility:** high. Auth environment wiring and one test can be reverted independently.
- **Unknowns:** Which content flow should first assert a session; whether the server can use emulated Auth while Firestore stays on real dev without user-mapping or rules issues; whether `scenario-player` or a new content route is the best target; whether dev Firestore seed fixtures cover the chosen flow; whether the #496 hydration-wait and session-sync error-body items should stay separate.
- **What would change the ranking:** If the workshop and tracker emulator suites already fully cover auth/session behavior and content routes intentionally stay guest-only, lower it. If a production auth or session bug recurs, raise it.

## Ranking

1. **Complete production release and deploy protection (#605):** highest security consequence on a public repo, live settings already confirm the gap, and the work is a small workflow prerequisite plus repository and GCP settings with a clear completion check. The main uncertainty is whether #604 lands first and exactly how much IAM and key rotation is required.
2. **Rate-limit `/toolbelt/card-search`:** highest cost and abuse exposure created by a public site with a free LLM path; the route is confirmed unthrottled and the repo already has a 429 pattern to reuse. The threshold and key identity need traffic data before shipping.
3. **Salvage the fork-safe PR CI subset of #604 and retire #602:** directly caused by the public transition, covers a concrete secret exposure and a future fork PR failure, and clears stale Actions work. Ranked below the two P1 hardening items because there are no forks yet and the scope depends on whether outside contributions are wanted.
4. **Show a rendered example result on Card Search and Deck Check:** strongest product-facing first-use gap, backed by two live comparable pages and direct source evidence. Cheap, reversible, and independent of the security work, but lower consequence than a production credential or LLM cost hole.
5. **Make content E2E cover a signed-in session (#496):** real test blind spot with a clear fix path, but narrower user exposure and more CI/real-dev data nuisance than the four above.

Evidence that would reorder: if #604 lands or #605 is finished, candidate 1 drops out. Production analytics showing little Card Search volume lowers candidate 2; existing edge rate limiting would reduce its scope. A decision to keep the project owner-only and never accept forks lowers candidate 3, while an actual fork PR failure would raise it. Analytics showing visitors already use the tools confidently lowers candidate 4. A production auth incident or a decision to make signed-in content flows first-class raises candidate 5.

## Duplicates and already-solved work

- #113 (content-to-Toolbelt links) is already open, unassigned, and Ready from the 2026-12-23 selection; it remains unimplemented and is not re-ranked here. #587 (builder search), #594 (remaining zero-output sources), #595 (builder layout), and #621-#625 (2026-12-29 audit fixes) are open and assigned; excluded.
- #605 already tracks candidate 1; selected work should update/claim #605 rather than create a duplicate, and #591 overlaps its release-command work and PR #604's `release.sh` changes. #604 and #602 exist for candidate 3; #496 exists for candidate 5; the 2026-12-23 discovery recorded candidate 3 (sample results) without creating an issue. No open issue covers candidate 2 (Card Search rate limiting).
- The 2026-12-23 discovery recorded candidate 1 (content links, selected as #113 and still open Ready), candidate 2 (content E2E signed-in sessions), candidate 3 (sample results), candidate 4 (unknown-token tracker throttle), and candidate 5 (ops runbook). The unselected items remain unshipped, not solved. The 2026-12-24 discovery recorded builder search and explicitly deferred Card Search rate limiting; it did not record the other gaps. #587 is the selected builder-search ticket.
- #592 already shipped builder search improvements (Cards-only API, did-you-mean, result limit, analytics). Builder autocomplete/fuzzy work belongs to #587 and is not duplicated here.
- Unknown tracker token rate limiting (#496 comment) is still a real gap, but it is not in the top five after the public-release security items; keep it as the next security follow-up if candidate 2 ships.
- #232 ops CLI runbook is still open and `docs/ops-runbook.md` is still missing; this discovery records it under alternatives because direct user impact is lower.
- PR #563, #564, and draft #520 are clean with green checks against `main`; #552 is `CONFLICTING`/`DIRTY`, and #560/#561 are stacked on #552's branch with no checks. They remain in review; only #602 is folded into candidate 3 as obsolete cost-only work. A broader stale-PR cleanup including the #552 stack is an alternative, not bundled here.
- The earlier audits (`docs/audits/2026-12-27-pokedojo.md`, `docs/audits/2026-12-29-pokedojo.md`) record the known tracked browser-context finding and its removal, and CI runs `pnpm ops scan-contexts` in the lint job (`.github/workflows/ci.yml:52`). The fresh 2026-12-30 scan has no saved report in the repository, so fresh secret-scanning verification remains an open verification item rather than a closed task.

## Alternatives and non-goals

- **Public repo front door:** the repo has no description, homepage, topics, or license; README is 38 lines and has no setup/test/license guidance; `docs/INDEX.md` says “Last updated: 2026-12-25” and still lists analytics as a launch blocker and only 4 open issues. This is cheap public-repo polish, but it does not fix a security, cost, or user-facing product gap, so it is not ranked.
- **Finish the ops runbook (#232):** `docs/ops-runbook.md` is still missing and the ingest skill carries a partial stale schedule; useful for operators and agents, but lower direct user impact. It pairs naturally with #233 `run-local` if that ships.
- **Unknown tracker token throttle (#496):** a well-formed unknown bearer token still causes a Firestore read before the per-token rate limit (`apps/web/app/features/tracker-sync/receive-battle-log.ts:115-118`, `require-tracker-token.ts:14-22`). Worth scheduling after Card Search limiting, or in the same abuse-protection pass if the mechanism is shared.
- **Other #496 follow-ups:** hydration waits, bounded session-sync error body, and Vite dep scan remain separate small items; do not bundle them into candidate 5 without a decision.
- **Triage `tcgplayer-articles` zero output:** `pnpm ops status` shows 1 zero-output source; #594 is already in progress for cumulative ingest output health, so wait for that work before opening another ingest ticket.
- **Deck Audit consistency axis (#440), Gyms data (#111), Dojo scenario work (#12/#262/#264), navigation (#110), Academy rewrite (#109), browser scraping (#116), new ingest sources (#197/#198/#199), BQ dedupe (#172):** flag-off, future, or larger workstreams outside this pass.
- **Release notes backfill or edits:** release notes are live through v0.22.0 and the page works; no gap found in the shipped surface.
- **Repository description/license and stale branch cleanup:** 306 remote branches and 54 unique remote tags are visible on the public repo; branch cleanup and the #552 PR stack are useful housekeeping, not product or security work.

## Assumptions and open questions

Assumptions:

- Focus is an open-ended post-public pass on safety, public-repo readiness, and first-use quality, not a specific feature prompt. Validation: confirm the focus at selection; if the user wants only product or only infrastructure, the ranking should change.
- Baseline is `origin/main` at `2952e34a`; local `main` has pre-existing uncommitted files. Impact: low. Validation: start implementation from a fresh worktree on latest `origin/main`.
- Live checks reflect 2026-12-30 local time (some GitHub timestamps are 2026-12-31 UTC). Impact: low. Validation: re-run live checks and issue/PR scans before ticket capture.
- Public repository fork behavior is inferred from GitHub's documented rule that repository secrets are not passed to `pull_request` workflows from forks, combined with `.github/workflows/ci.yml`; no fork PR exists to exercise it. Impact: medium. Validation: create a test fork PR or a controlled workflow test before relying on the fix.
- Pattern matching used four public HTML pages on 2026-12-30; PokemonCard.io returned a Cloudflare 403 and was excluded. Dynamic widgets were not operated. Impact: medium. Validation: browser checks if a selected candidate needs parity detail.
- No production traffic, Vertex billing, or abuse telemetry is available in the repo; cost and abuse impact is inferred from the code path. Impact: medium. Validation: infrastructure metrics or logs if candidate 2 proceeds.
- The live GCP WIF `attributeCondition` and deploy service-account role bindings were not read; candidate 1 relies on live GitHub settings and repository workflow evidence only for that part. Impact: medium. Validation: inspect WIF/IAM before implementing candidate 1.
- A fresh 2026-12-30 secret scan was run in this session but was not saved as a report, so it is not used as evidence; only the earlier audits and CI scan are cited. Impact: medium. Validation: produce and commit a reproducible security scan report before treating fresh secret verification as closed.
- Issue and PR scans ran with authenticated `gh` on 2026-12-30: 43 open issues and 8 open PRs reviewed; open issue searches for sample results and Card Search rate limiting found no matching issue. Impact: low. Validation: re-check before creating tickets.

Open questions:

- Which candidates should become tickets, and should candidate 1 update #605 rather than create a new issue?
- Should #604 be rebased and narrowed for candidate 3, or should the fork-safe CI change be a fresh smaller PR? Should #602 be closed now?
- Is outside contribution expected on the public repo, or is the repo public only for free Actions minutes? This changes the urgency of candidate 3.
- For candidate 2, should the limiter key on the anonymous session uid, IP, or both? What burst and hourly limits fit shared networks, and should the first request always pass?
- For candidate 1, should the `release.yml` environment edit and tag ruleset land before or with #604 and #591? Who owns the GCP IAM review and Firestore key rotation?
- Should a persisted security scan report be written before closing fresh public-repo secret verification?
- For candidate 4, should the example be static or a live deterministic sample? Which example card query and deck should it show, and where should it sit on the page?
- For candidate 5, which content flow should assert a signed-in session, and can the content server use emulated Auth without disturbing real dev Firestore data?
- Should public-repo polish (README, LICENSE, About, topics, docs/INDEX refresh, branch cleanup) be done as a separate small ticket after these five?

## Selection

Selected by Chris on 2026-12-30: all five candidates.

- Candidate 1, complete production release and deploy protection: existing issue #605 updated with the ticket contract and discovery links; Pokedojo board Ready, P1, M.
- Candidate 2, rate-limit `/toolbelt/card-search`: issue #630; Pokedojo board Ready, P1, M.
- Candidate 3, salvage the fork-safe PR CI subset of #604 and retire #602: issue #631; Pokedojo board Ready, P2, M.
- Candidate 4, show rendered example results on Card Search and Deck Check: issue #632; Pokedojo board Ready, P2, S.
- Candidate 5, make content E2E cover a signed-in session: existing issue #496 updated and retitled; Pokedojo board Ready, P2, M.

No stage labels were applied. Planning, specs, and implementation have not started.
