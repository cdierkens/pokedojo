# Web clients write user Workspaces to Firestore directly

**Status:** superseded by [ADR-0008](./0008-server-verified-identity-and-workspace-writes.md)

Workshop data (Decks, DeckVersions, Games) needed durable, cross-device,
offline-capable storage, but the architecture rule said `apps/ingest` is the
only Firestore writer and the web app had no auth. We adopted Firebase Auth
(anonymous-first with account linking, open sign-ups) and let the Firebase
**client** SDK write `workspaces/{uid}/…` directly, using
`persistentLocalCache` for local-first offline sync so we own no sync code.
Security rules confine each user to their own subtree and deny client access
to everything else — so the "ingest is the sole writer" invariant is amended,
not broken: it now applies to **pipeline collections only**; user-owned
Workspace data is client-written by design.

## Considered Options

- **DIY LWW sync** (IndexedDB + token-guarded resource route + admin SDK):
  rejected — ~200 lines of owned sync code and a pseudo-auth token, when real
  auth was overdue anyway.
- **LiveStore** (Effect-native local-first): rejected — pre-1.0,
  Cloudflare-oriented sync backends on a GCP stack, and it replaces the
  `WorkspaceStore` model rather than implementing it.
- **Zero / ElectricSQL / PowerSync / Replicache**: rejected — require
  Postgres-family backends or are in maintenance mode.

## Consequences

- The IndexedDB and filesystem `WorkspaceStore` layers and CLI deck/game
  entry are deleted; the web UI is the sole entry surface.
- Firestore security rules become a deployed, tested artifact
  (`firestore.rules`).
- Anyone can sign in and get an isolated workspace; abuse surface is limited
  to their own subtree.
