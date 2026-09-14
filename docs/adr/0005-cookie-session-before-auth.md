# ADR 0005: Cookie Session Before Real Auth

**Status:** superseded by [ADR-0008](./0008-server-verified-identity-and-workspace-writes.md) — identity is now server-verified via the `pokedojo-auth` cookie. The `pokedojo-session` cookie and `dojo-session.server.ts` were removed in #405; Dojo and Gym progress is keyed on the verified Firebase uid (anonymous or linked), with no backfill of old device-keyed progress.

We will persist Dojo progress via an anonymous per-device cookie session (`pokedojo-session`) before adding real user accounts. Magic-link email auth is planned as a later phase, at which point anonymous `sessionId`-keyed progress will migrate to `userId`-keyed on sign-up.

The alternative was to build magic-link auth first (we already have `packages/email`) so progress is cross-device from day one. We rejected it because the Dojo code already contains a `getSessionId` function shaped for cookies (`apps/web/app/routes/dojo._index.tsx`) — it just never sets the cookie. Finishing that is ~20 lines vs. 1-2 weeks of session middleware, account UI, and email verification flow. Every week of auth infra is a week the Dojo can't be studied.

Trade-off accepted: progress does not sync across devices until phase 2. Tolerable for user zero (a solo player studying on one machine). Migration path is a straightforward rekey (`sessionId → userId` on account link), not a rewrite.
