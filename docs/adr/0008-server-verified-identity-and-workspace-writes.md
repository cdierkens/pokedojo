# ADR 0008: Server-verified identity and server-authoritative Workspace writes

**Status:** accepted — implemented (#400–#405 landed; `firestore.rules` deny all client access; Dojo progress is keyed on the verified uid and `pokedojo-session` is retired)
**Supersedes:** ADR-0005 (cookie session before auth), ADR-0007 (Firebase client writes for workspaces)

## Context

ADR-0005 deferred real auth by keying Dojo progress to an anonymous per-device
cookie. ADR-0007 deferred server auth a different way — it let the Firebase
**client** SDK write Workshop data (`workspaces/{uid}/…`) directly, using
`persistentLocalCache` for local-first, offline-capable storage, specifically
so no sync code needed to be owned server-side.

Both deferrals are now the blocker. Dojo progress can't sync across devices
(device-keyed, not person-keyed) and Workshop is about to grow into a full
deck tool, kata tracking, and other saved-user features that need a
server-authoritative data model to build on.

## Decision

- **Establish server-verified identity first, independently** (#400). The
  client exchanges its Firebase ID token at a resource route; the server
  verifies it with the Admin SDK and sets an httpOnly session cookie
  (`pokedojo-auth`, a Firebase session cookie, 14-day max, re-exchanged on
  every client `onIdTokenChanged` tick). It lands alongside ADR-0005's
  `pokedojo-session` device cookie rather than replacing its value in place —
  the Dojo routes rewrite that cookie on every load, so sharing the name
  would clobber the auth session. #405 retired `pokedojo-session`, leaving one
  cookie and one session system.
- **#400 ships on its own release**, before any consumer adopts it. Dojo
  progress (#405) and Workshop (#401–#404) each migrate to verified identity
  independently, on their own timelines, not as one atomic chain.
- **Workshop moves to server-authoritative writes** (#401–#404): a
  server-side `WorkspaceStore` adapter, reads and writes moved onto loaders
  and actions, and the client Firestore path deleted with `firestore.rules`
  locked down. This reverses ADR-0007's client-write model.
- **Reads land first (#402), with a guest fallback.** Loaders read the
  workspace for the cookie's verified uid; a request with no valid session
  gets empty/`null` data and the client revalidates once the token exchange
  sets the cookie. The heal-on-read that re-derived stale game summaries no
  longer writes back — it is a pure re-derivation on every read
  (`refreshGameSummary` in `packages/logic`).
- **Writes follow (#403) as per-route `action`s** discriminated by an
  `intent` field and validated server-side with Effect Schema. Battle-log and
  decklist parsing run on the server inside the action; ids and timestamps
  are minted server-side. Expected failures (not found, unparseable log,
  malformed backup, no session) return as inline action data so the client
  can roll back; infra failures still reach the `ErrorBoundary`. After #403
  the browser issues no Firestore writes; the client adapter is dead code
  until #404 deletes it.
- **Mutations adopt `useFetcher`-based optimistic UI** as part of #403, not
  as later polish — the round trip is rendered from `fetcher.formData`
  immediately and rolled back on failure. This is the standard React Router
  pattern for masking server-round-trip latency without owning sync code.

## Consequences

- **Offline-first Workshop editing is dropped, deliberately.** ADR-0007's
  guarantee (view/edit decks with no network via `persistentLocalCache`) no
  longer holds once #404 deletes the client Firestore path. This is an
  accepted trade-off, not a gap to be quietly reclaimed — there is no planned
  service-worker or local-cache follow-up at this time. If offline editing is
  needed later, it requires a new decision, not an assumed carry-over from
  this one.
- Every Workshop read/write becomes a server round trip; perceived latency is
  addressed via optimistic UI, not local-first storage.
- Firebase Auth stays on the client (sign-in, linking, sign-out); only client
  **Firestore** access is removed.
- Verified identity lives in its own `pokedojo-auth` cookie. The
  `pokedojo-session` device cookie coexisted with it until #405 re-keyed Dojo
  progress on the uid and retired it. Anonymous progress written under the old
  device UUID was deliberately not backfilled.
- #401–#404 land sequentially in a single-developer, dev-then-release
  workflow with no independent production deploys between them, so there is
  no real window where client and server writers are simultaneously live
  against production data. No dual-writer test is required under this
  workflow; if deploys become independent (e.g. a team with staged rollouts),
  this assumption must be revisited and a coexistence-window test added.
