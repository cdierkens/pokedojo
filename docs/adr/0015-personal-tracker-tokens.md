---
status: accepted
---

# Personal tracker tokens alongside cookie identity

PTCGL Tracker is a desktop app with no browser session, so it can't use
PokeDojo's only identity: the `pokedojo-auth` session cookie (ADR 0008). We
added a second, narrow credential, a **personal tracker token**. It's minted
per device by a signed-in account, stored only as a SHA-256 hash in
`trackerTokens/{hash}`, never expires, and can be revoked from `/account/tracker`.
Exactly one route, `POST /api/battle-logs`, accepts it, and it can only create
Synced logs in its owner's Workspace. That route never reads the cookie, and no
other route reads `Authorization`. Cookie identity remains the only way to read or
change anything else.

## Considered Options

- **OAuth / device authorization flow**: rejected for v1. It adds refresh
  handling to every destination site and to the tracker. The tracker's
  destination config is versioned, so a `device` auth type can be added later
  without breaking existing tokens.
- **A general `/api/*` bearer middleware**: rejected. It would make every
  future API route token-reachable by default, so write-only would depend on
  remembering to opt out rather than holding by construction.
- **Expiring tokens**: rejected. Sync must keep working without a visit to
  the site, and an expired token silently stops delivery mid-session.
  Revocation covers the threat instead.

## Consequences

- Tokens live in users' OS keychains, so changing the format or hashing scheme
  requires keeping old tokens resolvable, or asking every user to re-connect.
- Anonymous accounts can't mint tokens, because they're deleted after 30 days.
- Any new token scope is a new decision. It is not implied by this one.
