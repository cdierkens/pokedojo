---
title: Public homepage refresh implementation plan
status: active
date: 2026-12-19
---

# Public homepage refresh implementation plan

## Source

- Spec: `docs/specs/2026-12-19-public-homepage-refresh.md`
- Brief: `docs/briefs/2026-12-19-public-homepage-refresh.md`
- Challenge report: `docs/reports/challenge-artifact-plan-2026-12-19-public-homepage-refresh-round-3.report.json`

## Approach and decisions

Three vertical slices, ordered so the homepage never promises a newsletter unsubscribe before the email path supports it:

1. Refresh the public homepage body around the live product: player-facing hero, Card Search / Deck Legality Check / Deck Workshop cards, Academy / Articles / Newsletter / Toolbelt surface links, date-sorted article previews with empty state, updated metadata, and no waitlist / Archive / coming-soon Dojo copy.
2. Align the existing Dojo Dispatch email path and add app-managed signed unsubscribe links: shared HMAC token helper, Firestore `isWaitlisted: false` + `unsubscribedAt`, `/newsletter/unsubscribe` route, Dojo Dispatch template/subject, per-recipient unsubscribe URLs in the CLI send script, and `NEWSLETTER_UNSUBSCRIBE_SECRET` wiring for Cloud Run and CLI.
3. Add the homepage newsletter signup form and Firestore subscribe action with the approved consent/unsubscribe copy, state handling, and E2E coverage; then reconcile the current-state index rows.

User decisions carried from discovery/spec:

- Audience: competitive players first; omit technical-partner proof from the homepage lead.
- Headline tools: Card Search, Deck Legality Check, Deck Workshop; omit Deck Audit while `deck-radar` is off and 404 in production.
- Presentation: static feature cards plus existing MDX article previews; no new search/meta/newsletter data endpoints.
- Future Dojo: omit from homepage; live surfaces only.
- Newsletter storage: existing Firestore `waitlist` collection; keep MailerSend CLI-only; no contacts/list client, no `@pokedojo/email` dependency in `apps/web`, no new MailerSend secrets.
- Email and unsubscribe: Dojo Dispatch branding, remove waitlist CTA, app-managed HMAC-SHA256 signed unsubscribe link verified with `NEWSLETTER_UNSUBSCRIBE_SECRET` shared by web and CLI; valid unsubscribe sets the existing waitlist doc `isWaitlisted: false` and `unsubscribedAt`; `listWaitlistEmails` already filters `isWaitlisted == true`.

Implementation direction:

- Put the pure signed-token and email-normalization helpers in `packages/logic` (no env reads, no IO), exported through `packages/logic/src/index.ts`, so both `apps/web` and `scripts/send-newsletter.mts` share them without adding an `apps/web` dependency on `packages/email`. Define `normalizeNewsletterEmail(email) = email.trim().toLowerCase()`. Token format is `v1.<base64url(normalizedEmail)>.<base64url(HMAC-SHA256(v1.<base64url(normalizedEmail)>, NEWSLETTER_UNSUBSCRIBE_SECRET))>`; verification rejects version/payload/format mismatch and uses `crypto.subtle.verify` (or a constant-time compare) rather than string equality.
- Add `unsubscribeFromWaitlist` beside the existing waitlist functions in `packages/db/src/firestore.ts`, update the existing doc(s) by normalized email, and export it through `packages/db/src/index.ts`. Use `normalizeNewsletterEmail` in `addToWaitlist` input handling, the web signup action, token encode/verify, and unsubscribe lookup. Resolve matches through an environment-scoped waitlist read (for example the same `scopedCollection.where("isWaitlisted", "==", true).get()` path used by `listWaitlistEmails`) and match every doc whose stored `email` normalizes to the token email or whose doc id normalizes to it; update all matches to `isWaitlisted: false`, `unsubscribedAt`, and `updatedAt` so `listWaitlistEmails` excludes them even for legacy non-canonical ids or duplicate email docs. Keep only truly missing docs and environment mismatches as benign no-op responses; never throw on missing docs or expose details.
- Add a static React Router route `apps/web/app/routes/newsletter.unsubscribe.tsx`. Flat routes rank the static `unsubscribe` segment above `newsletter.$editionId.tsx`. The GET loader validates the token and renders a confirmation page without mutating Firestore; only the POST action with the same signed token performs the unsubscribe. This avoids email security scanners or prefetchers auto-following the link and unsubscribing a subscriber. Valid, invalid, tampered, and already-unsubscribed states return generic pages without echoing subscriber details or listing subscribers.
- Extend the newsletter email render/template with an `unsubscribeUrl` prop. Extract testable builders in `packages/email`: `newsletterSubject(editionId)` (Dojo Dispatch subject, no PokeDojo Weekly/waitlist wording) and a batch builder that accepts an edition, normalized recipient emails, and a `(email) => unsubscribeUrl` function and returns per-recipient rendered messages. Change `SendBulkOptions` so each recipient entry carries its own rendered `html` and optional `text` (for example `recipients: readonly { email; name?; html: string; text?: string }[]`), and `sendBulk` posts one message per recipient to `/bulk-email` using that recipient's body. `scripts/send-newsletter.mts` becomes a thin env/read/build/send/update-status driver over those helpers.
- Configure `NEWSLETTER_UNSUBSCRIBE_SECRET` via Pulumi config secret in `infra/web.ts` for dev and prod and require it in the CLI script like the existing MailerSend env vars. Do not edit `.envrc`; the human provisions the local secret. Add a shared fixture test: a fixed test secret and email generate a token through the CLI-facing helper and the web route verifies the same token with that secret, asserting the Firestore update.

## Rejected alternatives

- **MailerSend contacts/list integration:** rejected because the existing sender reads Firestore `waitlist` and the spec forbids adding a contacts client, web email dependency, or new MailerSend secrets.
- **Provider-only unsubscribe suppression without an app link:** rejected because the current send path posts no unsubscribe header or link, so a user-visible, testable opt-out would not exist.
- **Storing unsubscribe tokens per subscriber in Firestore:** rejected in favor of HMAC-signed email tokens; no extra collection/field backfill is needed and tampering is rejected by signature verification.
- **Merging the homepage and newsletter work into one slice:** rejected because the homepage can ship without the email path and because intermediate states must not promise an unsubscribe that is not live.
- **Adding a web unsubscribe preferences center:** rejected as outside this spec.

## Repo facts

- `apps/web/app/routes/_index.tsx:21-80` contains the waitlist action and unsorted filesystem article preview loader; `:93-214` renders the Archive + Dojo hero/waitlist, Archive section, and coming-soon Dojo section; `:219-227` uses `buildMeta` with `type: "website"` and `noSuffix: true`. `apps/web/app/lib/structured-data.ts` hardcodes the `webSiteJsonLd()` description, and `apps/web/app/lib/structured-data.test.ts` covers it.
- `apps/web/app/components/WaitlistForm.tsx` composes `Input` and `Button`; `WaitlistForm.test.tsx` tests it; `apps/web/tests/e2e/brand.spec.ts` asserts the placeholder and Join button. `apps/web/tests/e2e/account.spec.ts:5-12,21-26` also loads `/` and asserts the header Sign in link.
- `apps/web/app/routes/articles._index.tsx:42-56` sorts articles by `publishedAt` descending. Home previews currently slice three directory entries without sorting.
- `apps/web/app/routes/toolbelt._index.tsx:39-113` shows the existing Link card pattern and the live tool labels; Card Search, Deck Legality Check, and Deck Workshop routes return 200 live, while `/toolbelt/deck-audit`, `/dojo`, and `/gyms` return 404.
- `apps/web/app/root.tsx:94-114` wraps every page in the shared header nav and `NotificationArea`; `feature-flags.server.ts:23-38,48-63` enables the Dojo nav link in localhost/dev, so homepage E2E assertions must scope to the page `<main>` or named sections.
- `packages/db/src/firestore.ts:36-74` defines `WAITLIST_COLLECTION`, `addToWaitlist` (writes lowercase doc id, `isWaitlisted: true`, `createdAt`, `updatedAt`), and `:77-101` `listWaitlistEmails` filters `.where("isWaitlisted", "==", true)`. `ScopedDb` scopes the collection by environment (`packages/db/src/scoped-db.ts`).
- `packages/email/src/templates/newsletter-edition.tsx:30,35,102-120` still brands the email PokeDojo Weekly, tells readers to join the waitlist, and has no unsubscribe link. `packages/email/src/templates/newsletter-edition.test.tsx` asserts the current CTA copy.
- `packages/email/src/render.ts:10-25` renders one HTML/text pair from an edition; `packages/email/src/mailersend.ts:5-14` exposes `sendBulk` and `sendEmail`; `packages/email/src/mailersend-live.ts:40-58` maps recipients to messages with the same shared `opts.html`/`opts.text` before posting `/bulk-email`. `packages/email/src/templates/newsletter-edition.test.tsx` is the existing template test seam.
- `scripts/send-newsletter.mts:8-10,31-47,77,80-82,105-118` requires `MAILERSEND_API_KEY` and `MAILERSEND_FROM_EMAIL`, renders once, reads waitlist emails, and sends batches with a hardcoded PokeDojo Weekly subject containing the edition id. No `NEWSLETTER_UNSUBSCRIBE_SECRET` exists today.
- `infra/web.ts:17-20,33-41` already reads `pulumi.Config` values (for `showcaseOwnerEmail`); no MailerSend env is configured on Cloud Run.
- `packages/logic/src/index.ts` is the pure-logic barrel and already exports feature folders; `packages/logic/package.json` supports vitest and Node types. `packages/db/package.json` supports vitest and emulator integration tests (`test:integration`). `apps/web/package.json` has `test` and `test:e2e` scripts and no `@pokedojo/email` dependency.
- Existing route tests use `createRoutesStub`/mocked layers (for example `apps/web/app/features/card-detail/card-detail-route.test.tsx` and `showcase-loader.test.ts`); Effect actions expose explicit TaggedError-style failures and route tests mock `@pokedojo/db` layers where needed.
- UI rules in `docs/agents/ui-guidelines.md` require `@pokedojo/ui` primitives, semantic tokens, labelled controls, pending/empty/error states, and no hand-rolled inputs/buttons. `packages/ui/src/index.ts` exports `Button`, `Input`, `Field`, `Callout`, `EmptyState`, `Panel`, `Badge`, `H1/H2/P`, and related primitives.

## Slices

### Slice 1: Publish a live-product homepage body

- **Value:** A visitor landing on `/` sees the player-facing hero, live tool cards, surface links, and newest articles with no stale Archive or coming-soon Dojo copy.
- **Scope:** Refresh `_index.tsx` main content, sort and limit article previews by `publishedAt` descending (up to three), add an explicit empty state, update page meta/JSON-LD description, and remove the waitlist form/markup temporarily until Slice 3 adds newsletter signup. Excludes the newsletter form/action and email/unsubscribe work.
- **Touches:** `apps/web/app/routes/_index.tsx`, likely a small homepage feature module for article selection/cards, `apps/web/app/lib/structured-data.ts`, `apps/web/app/lib/structured-data.test.ts`, `apps/web/tests/e2e/brand.spec.ts`, new route/component tests under `apps/web/app/features/home/` or the route test area. Revalidate `WaitlistForm` references before removing from the route; keep the component file until Slice 3 decides its replacement.
- **Acceptance criteria:** Spec requirements 1-6, 13-15; ACs for main-scoped tool cards, hero copy and Toolbelt/Academy links, absence of waitlist/Archive/coming-soon/future Dojo copy and flag-gated routes, visible surface labels, sorted previews with populated/empty states, metadata/JSON-LD, real link navigation, accessible primitives/tokens.
- **Verification:** `pnpm --filter web test`; `pnpm --filter web test:e2e -- tests/e2e/brand.spec.ts tests/e2e/account.spec.ts`; `pnpm lint`; `pnpm typecheck`; manual dev load of `/` checking main-scoped links and confirming `/toolbelt/card-search`, `/toolbelt/deck-check`, `/toolbelt/workshop` resolve while `/toolbelt/deck-audit`, `/dojo`, `/gyms` are absent from main. Expected: all tests pass; E2E scoped to `<main>` ignores the dev-only Dojo nav link; account header sign-in still visible.
- **Docs updates:** None until the final slice (homepage remains marked needs refresh in `docs/INDEX.md` during intermediate state).
- **Depends on:** None.
- **Rollback or stop:** Revert `_index.tsx` and homepage tests/e2e changes; stop if the route copy or primitive composition conflicts with `docs/agents/ui-guidelines.md` or if E2E writes against shared dev data unexpectedly.

### Slice 2: Align Dojo Dispatch emails and ship signed unsubscribe links

- **Value:** Existing subscribers receive Dojo Dispatch-branded emails with a working per-recipient unsubscribe link; unsubscribing updates Firestore so future CLI sends skip that address.
- **Scope:** Pure normalization and signed token helpers in `packages/logic`; `unsubscribeFromWaitlist` and normalization-safe waitlist handling in `packages/db`; `/newsletter/unsubscribe` confirmation route (GET read-only, POST mutates) with generic responses and no subscriber detail/list exposure; email template and render updates with `unsubscribeUrl`; testable `packages/email` subject/batch builders and per-recipient `sendBulk` contract; thin CLI driver with `NEWSLETTER_UNSUBSCRIBE_SECRET` env checks; Pulumi secret wiring for web; shared fixture and unit tests for token, normalization, template/subject, db update, route behavior, and bulk payload. Excludes homepage signup form/action (Slice 3).
- **Touches:** `packages/logic/src/newsletter/*` + `packages/logic/src/index.ts`; `packages/db/src/firestore.ts`, `packages/db/src/index.ts`, db tests; `apps/web/app/routes/newsletter.unsubscribe.tsx` + route loader/action tests; `packages/email/src/templates/newsletter-edition.tsx`, `render.ts`, `mailersend.ts`, `mailersend-live.ts`, `index.ts`, email tests and new builder tests; `scripts/send-newsletter.mts`; `infra/web.ts`; docs only if needed for env config.
- **Acceptance criteria:** Spec requirements 10, 11, 16-18; ACs for rendered Dojo Dispatch template/CLI subject with no waitlist/early-access CTA, per-recipient signed unsubscribe URL, email normalization consistency across signup/token/Firestore lookup, GET confirmation page never mutating, POST valid unsubscribe writing `isWaitlisted: false` and `unsubscribedAt`, `listWaitlistEmails`/next send exclusion including legacy non-canonical and duplicate docs, benign generic invalid/tampered/already-unsubscribed/missing-doc/env-mismatch responses with no crash or subscriber echo, CLI-token-to-web shared-secret fixture verification, per-recipient `sendBulk` contract, and `NEWSLETTER_UNSUBSCRIBE_SECRET` config.
- **Verification:** `pnpm --filter @pokedojo/logic test`; `pnpm --filter @pokedojo/db test`; `pnpm --filter @pokedojo/email test`; `pnpm --filter web test`; `pnpm lint`; `pnpm typecheck`; manual dry-run with a test edition and env: `pnpm tsx scripts/send-newsletter.mts <approved-edition-id> --dry-run` (expects logged subscriber list and no send; verify token generation path with unit tests rather than writing prod data). Expected: token tests cover format/normalization/wrong secret/tampered/malformed rejection and the shared CLI-to-web fixture; normalization tests cover trim/uppercase, legacy non-canonical ids, and duplicate docs; route tests cover GET no-write confirmation, POST write, and benign generic invalid/tampered/already/missing/env-mismatch pages; email tests cover Dojo Dispatch template/subject, no waitlist CTA, per-recipient unsubscribe URLs, and `sendBulk` payload with unique HTML per recipient; db tests show all matching legacy/duplicate docs receive `isWaitlisted: false`, `unsubscribedAt`, and are excluded from `listWaitlistEmails` (run `pnpm --filter @pokedojo/db test` plus the existing emulator harness when a live Firestore query contract needs checking); `/newsletter/unsubscribe` resolves as a static route without colliding with `$editionId`.
- **Docs updates:** None required beyond env-secret configuration notes in the PR/plan; update `docs/INDEX.md` email note only if final wording needs the new CLI secret.
- **Depends on:** None (can be built alongside Slice 1, but deploy only with secret configured). Prefer after Slice 1 only to keep review scope small.
- **Rollback or stop:** Revert helper/db/route/email/script/infra diff and remove the new secret env; old sent links simply stop matching if the secret changes. Stop before deploy if `NEWSLETTER_UNSUBSCRIBE_SECRET` is not provisioned in Pulumi for dev/prod and locally for the CLI; stop if `sendBulk` provider payload shape cannot carry per-recipient HTML, or if static route ordering fails for `/newsletter/unsubscribe`.

### Slice 3: Add homepage newsletter signup and finalize current-state docs

- **Value:** A visitor can subscribe to the Dojo Dispatch from the homepage with the approved consent/unsubscribe copy, sees pending/success/error states, and the email promise is already backed by Slice 2.
- **Scope:** Replace waitlist form/markup with a newsletter signup form component using labelled `Input`/`Button` primitives; update homepage action validation via Effect Schema and write to existing Firestore `waitlist` collection; replace `WaitlistForm` usage/test (delete or rename obsolete component after confirming no callers); update E2E brand spec for main-scoped signup labels/copy/no waitlist wording; add action/component tests for invalid email, pending, success, storage failure; verify package/infra guardrails; update `docs/INDEX.md` final rows.
- **Touches:** `apps/web/app/routes/_index.tsx`, homepage newsletter form component, `apps/web/app/components/WaitlistForm.tsx` + `WaitlistForm.test.tsx`, `apps/web/tests/e2e/brand.spec.ts`, route/action tests, `docs/INDEX.md`; revalidate no other `WaitlistForm` callers before deleting.
- **Acceptance criteria:** Spec requirements 7-9, 12, 14, 16; ACs for labelled email input/submit, valid email write to existing Firestore `waitlist` collection, invalid email explicit error without write, storage failure callout without false success, pending/success states, Dojo Dispatch purpose/consent/unsubscribe-link copy with no waitlist wording, package/secret guardrails (`apps/web/package.json` has no `@pokedojo/email`; `packages/email` has no contacts/list client; `infra/web.ts` has no MailerSend secrets), tokens/primitives review, and updated tests.
- **Verification:** `pnpm --filter web test`; `pnpm --filter web test:e2e -- tests/e2e/brand.spec.ts tests/e2e/account.spec.ts`; `pnpm lint`; `pnpm typecheck`; `pnpm test`; manual dev load of `/` checking main-scoped copy/links/form and submitting an invalid email to verify inline validation; check `git diff -- apps/web/package.json infra/web.ts` contains no forbidden dependency/secret. Expected: newsletter action test covers Firestore write with mocked layer; invalid/failure paths do not write; brand E2E asserts labelled form and no waitlist/Dojo/Archive main copy; account E2E passes.
- **Docs updates:** `docs/INDEX.md`: change Landing Page / Brand from `🟡 Needs refresh` to `🟢 Built`; update the Waitlist / Email Capture row to Newsletter signup (Firestore); update the Newsletter viewer row to reflect the signup/unsubscribe flow; update the Launch-Nice-to-Have newsletter item that currently says no web subscribe/unsubscribe flow exists; remove/update the homepage refresh launch-critical item if still present; add a Technical Specs table row for `docs/specs/2026-12-19-public-homepage-refresh.md`; keep CONTEXT.md unchanged (no durable changes).
- **Depends on:** Slice 1 and Slice 2.
- **Rollback or stop:** Revert the homepage form/action/tests and docs update; existing Firestore waitlist subscribers remain usable by the CLI. Stop if the form cannot reuse `addToWaitlist`/existing collection shape without a schema change, or if `docs/INDEX.md` updates would imply a durable terminology change requiring H5.

## Risks and stop points

- **Secret provisioning:** `NEWSLETTER_UNSUBSCRIBE_SECRET` must exist in Pulumi dev/prod and local CLI environment before Slice 2 deploys or sends; without it unsubscribe links cannot be generated/verified. Stop for human provisioning and record no secret values in repo docs.
- **Token rotation procedure:** (1) generate a new random secret outside the repo and set it with `pulumi config set --secret newsletterUnsubscribeSecret` for the dev/prod stacks; (2) update the local/CLI `NEWSLETTER_UNSUBSCRIBE_SECRET` value outside the repo; (3) deploy the web service so the route reads the new secret; (4) send the next edition from the CLI with the new secret. Previously emailed links signed with the old secret return the generic invalid-link page, so rotate only when prior issues are retired or accept that old links stop working; verification failure responses stay generic.
- **Email scanner prefetch:** GET requests to emailed unsubscribe URLs can be auto-followed by scanners/prefetchers. Mitigation: the GET loader never mutates Firestore; it only validates the signed token and renders a confirmation button, and only the POST action performs `isWaitlisted: false`. Tests assert GET leaves the doc unchanged and POST unsubscribes.
- **Route precedence:** confirm `/newsletter/unsubscribe` is handled by the static route rather than `newsletter.$editionId.tsx`; if not, adjust route ranking explicitly and cover with a route test.
- **Dev nav leakage:** Playwright localhost enables the Dojo flag in shared nav; all homepage E2E assertions must target `<main>`/named homepage sections, not the header. Do not weaken production feature flags to make tests pass.
- **Write side effects in E2E:** avoid submitting a valid signup against shared dev Firestore from content E2E; verify valid writes in mocked unit/action tests and use invalid submission for E2E.
- **No provider assumptions:** the unsubscribe path is app-managed; do not rely on unverified MailerSend unsubscribe injection or plan-dependent headers.
- **Normalization and legacy docs:** signup, token creation/verification, and unsubscribe lookup must all use `trim().toLowerCase()`; tests cover whitespace/uppercase input, existing docs without canonical fields, duplicate matches, and environment mismatch without throwing or cross-environment updates.
- **Scope guard:** do not add `@pokedojo/email` to `apps/web`, do not create MailerSend contacts/list methods, do not enable `deck-radar`, and do not add live search/meta previews.

## Out of scope

- Monetization, paywall, subscription, Dojo/Gyms/scenarios, and enabling Deck Audit.
- Sitemap, `llms.txt`, content cross-linking, navigation restructure, and analytics changes.
- MailerSend contacts/list integration, transactional email beyond the existing Dojo Dispatch template/send path, web email preferences center, and Firestore schema migrations.
- A visual rebrand, new design-system primitives, or live data previews from Card Search or Firestore.
