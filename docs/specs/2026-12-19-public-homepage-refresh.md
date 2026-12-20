---
title: Public homepage refresh for the live product
status: active
date: 2026-12-19
---

# Public homepage refresh for the live product

## Problem

The public homepage at `https://pokedojo.pro/` still presents the Phase 1 Archive + Dojo waitlist. Visitors see "The Archive + The Dojo", "Interactive training coming soon.", a waitlist form, three unsorted article previews, and a coming-soon Dojo section. The homepage body omits the live Toolbelt (Card Search, Deck Legality Check, Deck Workshop), Academy guides entry points, and Newsletter. Articles already have three preview cards plus Browse Articles and Explore Glossary links, but the previews are not sorted by date and the framing still uses stale Archive/Dojo naming. This contradicts the shipped product and buries the tools a competitive player can use today.

The waitlist email form is also being replaced by a Dojo Dispatch newsletter signup. No web subscribe action exists today; the CLI MailerSend sender reads subscribers from the existing Firestore `waitlist` collection through `listWaitlistEmails`. The email it sends still says "Join the waitlist for early access", brands itself "PokeDojo Weekly", and has no visible unsubscribe link.

## Goals and success signals

- A competitive player landing on `/` immediately sees live tools and guides, and can reach Card Search, Deck Legality Check, or Deck Workshop in one click.
- The homepage uses current surface names (Academy, Articles, Newsletter, Toolbelt) and contains no waitlist, coming-soon, or future Dojo messaging.
- A visitor can subscribe to the Dojo Dispatch from the homepage, with explicit validation, pending, success, and error states, and the existing Firestore subscriber source and CLI send path continue to work.
- Newsletter emails match the Dojo Dispatch promise, and recipients get a working unsubscribe path.
- Success is verified by updated route/component tests, email tests, and E2E checks plus a manual load of `/` and the live tool links.

## Users and use cases

- **Primary:** competitive Pokémon TCG players arriving from search, social, or word of mouth who want tools or guides now.
- **Secondary:** returning players who need a direct path back to Card Search, Deck Check, or Workshop.
- **Newsletter subscriber:** a visitor who wants the Dojo Dispatch, enters an email on the homepage, and can unsubscribe from an issue.
- **Site owner:** Chris sharing the site as a public showcase; the home page should reflect what actually ships.

## Requirements

1. Within the homepage main content, no section may render waitlist copy, "Interactive training coming soon", "The Dojo Coming Soon", "The Archive", or a coming-soon section.
2. The homepage hero must state a player-facing value proposition for competitive Pokémon TCG training and tools, and link directly to the Toolbelt and Academy.
3. The homepage must render feature cards for Card Search (`/toolbelt/card-search`), Deck Legality Check (`/toolbelt/deck-check`), and Deck Workshop (`/toolbelt/workshop`), each with the live tool name, a short player-facing description, and a direct Router link.
4. The homepage main content must not present `/toolbelt/deck-audit`, `/dojo`, or `/gyms` as live destinations while those routes are flag-gated or 404 in production.
5. The homepage must include a surface/content section within main content that names and links Academy (`/academy`), Articles (`/articles`), Newsletter (`/newsletter`), and the full Toolbelt (`/toolbelt`) using current CONTEXT.md surface names, with no "Archive" label.
6. The homepage article preview must be sorted by `publishedAt` descending and show at most three articles, with an explicit empty state when no articles exist.
7. The homepage must replace the waitlist form with a Dojo Dispatch newsletter signup form containing a labelled email input and a submit button.
8. The newsletter signup action must validate the email with Effect Schema and return an explicit error for an invalid email.
9. The newsletter signup must show a pending state while submitting, a success confirmation after subscribing, and an inline error callout when storage fails.
10. The newsletter signup must store the email in the existing Firestore `waitlist` collection so `listWaitlistEmails` and `scripts/send-newsletter.mts` continue to read it without migration.
11. The newsletter signup must not add a MailerSend contacts/list client, an `apps/web` dependency on `@pokedojo/email`, or new Cloud Run MailerSend secrets. The only new secret is the newsletter unsubscribe signing secret (`NEWSLETTER_UNSUBSCRIBE_SECRET`), shared by the web app and CLI and not a MailerSend credential.
12. Newsletter signup copy must describe the Dojo Dispatch email purpose, include an affirmative consent notice stating the email receives the newsletter, mention that each issue includes an unsubscribe link, and contain no "waitlist" wording.
13. All homepage navigation actions must be real links (Router `Link` or an equivalent accessible link primitive), not buttons with `onClick` navigation.
14. Homepage UI must compose `@pokedojo/ui` primitives with semantic Tailwind tokens, including accessible labels, focus states, loading states, and empty/error states.
15. Homepage metadata must keep the canonical URL, `type: "website"`, WebSite and Organization JSON-LD, and use a description that reflects the live free tools and guides rather than a coming-soon product.
16. Automated tests must cover the sorted article preview including the empty state, the newsletter signup validation/states, the email template/subject alignment, unsubscribe handling, and the updated homepage E2E behavior; existing account E2E coverage that loads `/` must continue to pass.
17. The newsletter email template and CLI subject must use Dojo Dispatch branding, remove the waitlist/early-access CTA, and include a working per-recipient unsubscribe link to `/newsletter/unsubscribe?token=<signed-token>` in each issue.
18. Opening a valid signed unsubscribe link (GET) must render a confirmation page without mutating Firestore; confirming the POST action with the same signed token must mark every matching normalized, legacy, or duplicate Firestore `waitlist` subscriber document as no longer subscribed (`isWaitlisted: false`, with `unsubscribedAt`) so `listWaitlistEmails` and subsequent CLI sends exclude it. Invalid, tampered, already-unsubscribed, missing, or environment-mismatched links must return a benign generic page without error, must not unsubscribe another address, must not reveal subscriber details, and must not list subscribers.

## Acceptance criteria

- [ ] Within the homepage main landmark, loading `/` shows feature cards with the live tool name, a short player-facing description, and direct links for Card Search, Deck Legality Check, and Deck Workshop; each link resolves to its live route.
- [ ] The homepage hero contains player-facing value copy and direct links to `/toolbelt` and `/academy`.
- [ ] Within the homepage main content (excluding the shared header nav), `/` contains no "waitlist", "The Archive", "coming soon", "Join the waitlist", or future Dojo copy.
- [ ] Within the homepage main content, the surface/content section visibly names and links Academy (`/academy`), Articles (`/articles`), Newsletter (`/newsletter`), and Toolbelt (`/toolbelt`), with no "Archive" label, and the homepage main content does not link to `/toolbelt/deck-audit`, `/dojo`, or `/gyms`.
- [ ] Article previews are ordered newest first by `publishedAt`, capped at three, and automated tests cover both populated and empty states.
- [ ] The newsletter signup form exposes a labelled email input and submit button, accepts a valid email, shows pending feedback, confirms success, and writes the email into the existing Firestore `waitlist` collection.
- [ ] Invalid email submission returns and renders an explicit validation error without writing to Firestore.
- [ ] Storage failure renders an inline error callout and does not show a false success confirmation.
- [ ] `scripts/send-newsletter.mts --dry-run` still reads the subscribed email through `listWaitlistEmails`.
- [ ] Newsletter signup DOM/copy asserts Dojo Dispatch purpose, consent wording, unsubscribe-link notice, and no "waitlist" wording.
- [ ] `apps/web/package.json` has no `@pokedojo/email` dependency; `packages/email` has no new contacts/list subscription client; `infra/web.ts` has no new MailerSend secrets.
- [ ] Homepage navigation controls are links and pass keyboard/focus checks.
- [ ] Homepage uses `@pokedojo/ui` primitives and semantic Tailwind tokens only, verified by review and the existing test/lint suite.
- [ ] Page meta, canonical URL, and WebSite/Organization JSON-LD remain valid and no longer describe a coming-soon product.
- [ ] Rendered newsletter email and CLI subject use Dojo Dispatch branding, contain no waitlist/early-access CTA, and include a per-recipient unsubscribe link.
- [ ] Automated email tests assert the Dojo Dispatch template and CLI subject contain no waitlist/early-access CTA and include a per-recipient unsubscribe URL with a signed token.
- [ ] Automated unsubscribe tests prove GET on a valid link renders a confirmation page and leaves Firestore unchanged; POST with the same valid token sets both `isWaitlisted: false` and `unsubscribedAt` on every matching normalized, legacy, or duplicate waitlist doc so `listWaitlistEmails` and the next CLI send exclude that address; invalid, tampered, already-unsubscribed, missing, or environment-mismatched links return a benign generic page without error or crash, do not unsubscribe arbitrary addresses, do not echo subscriber details, and never list subscribers; a token generated by the CLI verifies on the web route with the shared `NEWSLETTER_UNSUBSCRIBE_SECRET`.
- [ ] `NEWSLETTER_UNSUBSCRIBE_SECRET` is read by the web unsubscribe route and CLI sender, configured in `infra/web.ts` and CLI environment, and not a MailerSend credential.
- [ ] Updated route/component tests cover article sorting, empty state, and newsletter signup states; `apps/web/tests/e2e/brand.spec.ts` asserts the new homepage main-content behavior and `account.spec.ts` still passes.
- [ ] `pnpm lint`, `pnpm typecheck`, and the relevant web/email tests pass.

## Non-goals

- Monetization, subscription, or paywall work.
- Enabling or linking Deck Identity Radar / Deck Audit while `deck-radar` is off.
- Any Dojo, Gyms, or scenario launch work.
- Live data previews such as sample Card Search results, live meta snapshots, or latest newsletter content fetched from Firestore.
- A MailerSend contacts/list client, new transactional email integration beyond aligning the existing newsletter template/send path, or an email preferences center.
- Sitemap, `llms.txt`, content cross-linking, or navigation restructure changes.
- A full visual rebrand or new design-system primitives.

## Decisions

- **Audience:** competitive players first; technical-partner proof is not the homepage lead (Chris, 2026-12-19).
- **Tool highlights:** headline Card Search, Deck Legality Check, and Deck Workshop, plus Academy, Articles, Newsletter, and Toolbelt entry points. Deck Audit stays out while flag-gated and 404 in production (Chris, 2026-12-19).
- **Presentation:** static feature cards with direct links and the existing MDX article previews sorted by date; no new homepage data endpoints (Chris, 2026-12-19).
- **Future Dojo:** omit the Dojo and any coming-soon messaging from the homepage; show live surfaces only (Chris, 2026-12-19).
- **Newsletter storage:** replace the waitlist form with newsletter signup copy and write to the existing Firestore `waitlist` collection, keeping `scripts/send-newsletter.mts` and MailerSend CLI-only (Chris, 2026-12-19).
- **Newsletter email alignment and unsubscribe:** bring the newsletter email template and CLI subject into scope; align to Dojo Dispatch branding, remove the waitlist/early-access CTA, and add a working per-recipient unsubscribe link with tests (Chris, 2026-12-19).
- **Unsubscribe mechanism (decided):** app-managed signed links with a confirmation step. Each issue gets a unique `/newsletter/unsubscribe?token=<signed-token>` URL whose HMAC-SHA256 token encodes the normalized subscriber email and is verified with `NEWSLETTER_UNSUBSCRIBE_SECRET` configured for both Cloud Run (`infra/web.ts`) and the CLI. GET validates the token and renders a read-only confirmation page; POST with the same signed token updates all matching `waitlist` docs (`isWaitlisted: false`, `unsubscribedAt`); `listWaitlistEmails` already filters `isWaitlisted == true`, so CLI sends skip them with no new collection. GET never mutates, so email scanners/prefetchers cannot unsubscribe by opening the link. No MailerSend contacts client or provider template dependency is added.
- **Consent:** signup uses affirmative submission with visible purpose, consent, and unsubscribe-availability copy; no double opt-in or email confirmation in this pass.
- **Naming:** use `CONTEXT.md` surface names Academy, Articles, Newsletter, Toolbelt; retire "The Archive" from homepage copy. `docs/INDEX.md` and `CONTEXT.md` version references were reconciled in the brief.
- **Navigation pattern:** use Router `Link` cards/links as on other list pages rather than Button `onClick` navigation, and compose existing `@pokedojo/ui` primitives per `docs/agents/ui-guidelines.md`.

## Open questions

None blocking. The unsubscribe mechanism and email alignment are decided above; exact final marketing headline, copy wording, and visual spacing remain implementation polish within the requirements and PokeDojo voice.

## Risks and rollback

- **Risk:** newsletter signup writes to the existing `waitlist` collection, so legacy naming remains in code behind the new copy. Mitigation: keep the collection unchanged to preserve the CLI send path; rename only app-facing labels and components.
- **Risk:** unsubscribe links can be abused to remove other subscribers if they carry only a plain email address. Mitigation: HMAC-SHA256 signed tokens verified with `NEWSLETTER_UNSUBSCRIBE_SECRET`, constant-time verification, generic user-facing responses, and tests for invalid, tampered, and reused links. Rotating the secret invalidates old links, so document the rotation step in the plan.
- **Risk:** email security scanners or prefetchers may auto-follow GET links. Mitigation: the GET loader only validates the token and renders a confirmation page; only the POST action with the same signed token mutates Firestore, and tests assert GET leaves documents unchanged.
- **Risk:** replacing the form breaks `brand.spec.ts` or removes an auth header expectation in `account.spec.ts`. Mitigation: update E2E tests with new main-content-scoped homepage assertions and rerun both specs.
- **Risk:** mistakenly surfacing flag-gated routes (Deck Audit, Dojo, Gyms) in homepage content. Mitigation: keep main-content tests asserting those links absent and verify live HTTP 404s remain out of the homepage.
- **Risk:** invalid email or Firestore failure leaves a stale success state. Mitigation: explicit action error/success shapes and component tests for all states.
- **Rollback:** changes are limited to `apps/web/app/routes/_index.tsx`, homepage components/tests, a new unsubscribe route and Firestore update function, `packages/email` newsletter template/send support, `scripts/send-newsletter.mts`, `NEWSLETTER_UNSUBSCRIBE_SECRET` env wiring in `infra/web.ts` and the CLI environment, and current-state docs. Revert the diff if needed; no Firestore schema migration, new collection, or external MailerSend plan change is required.
