# App Shell & Auth Hygiene

**Date:** 2026-08-25
**Status:** Approved (brainstorm 2026-08-25)
**Depends on:** Anonymous-first auth (ADR 0007)

## Problem

Auth is real but invisible and workshop-scoped. A visitor on any non-Workshop
page has no idea they have an account; the sign-in UI is a one-off card buried
on the Workshop index; and the shell around it has accumulated six concrete
defects:

1. **Wrong loading primitive.** `WorkshopAuthBadge` returns a full
   `<PageSpinner label="Connecting…"/>` for a tiny inline widget.
2. **Hand-assembled composite.** The badge is raw `<div>`/`<p>` markup with a
   guest prompt that should be a `Callout`.
3. **Missing error/pending states** on the auth-adjacent actions
   (`handleCreate` never resets `isCreating` on failure; `handleDelete` has no
   pending state; `refresh` has no error state).
4. **Naming leak.** `workshopAuth`, `ensureWorkshopUser`, `WorkshopAuthBadge`,
   `WorkshopAuthError` — auth is site-wide but named like one page's feature.
5. **Stale copy.** The Workshop `meta` claims "nothing leaves your browser",
   but storage has been Firestore-synced since ADR 0007.
6. **Shell doesn't reflect identity.** Header/nav/footer have no auth
   affordance, and the CONTEXT.md 4-item nav model disagrees with the 5-item
   code.

## Goals

- Generalize auth naming off the `workshop` leak, so auth reads as site-wide.
- Add a global header account control with a correct (compact) loading state.
- Add a thin `/account` identity page (email, providers, sign-out).
- Replace the Workshop badge card with a `Callout` + a link to `/account`.
- Fix the stale copy and reconcile the nav model + glossary (done inline in
  CONTEXT.md as part of this brainstorm).

## Non-Goals

- No dropdown/avatar-menu primitive — `/account` is the single account surface
  in v1; the header control is a link/button, not a popover.
- No profile/social features (username, avatar upload, public profile).
- No deck-tool funnel (save-to-Workshop, search suggestions) — separate track.
- No Workshop action error/pending handling (create/delete/list) — separate
  "workshop hygiene" pass.
- No changes to Firebase Auth backend, `firestore.rules`, or the workspace
  storage layer (`firebase-workspace-store.ts`).

## Design Decisions

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Route | `/account`, not `/profile` | "profile" reads social and is already a Workspace synonym in CONTEXT.md |
| Header control | Compact `Button`/`Link`, no dropdown in v1 | Avoids building a new menu primitive; `/account` owns the flows |
| Sign-in flows | Move Google + email-link entry to `/account`; header links there | One canonical account surface instead of a buried card |
| Naming | Generalize **auth** identifiers only; leave `workshopDb`/workspace-store as-is | Auth is app-wide; the Firestore store genuinely is Workshop-scoped |
| Email-link redirect | `…/toolbelt/workshop` → `…/account` | Sign-in is no longer a Workshop-only action |

## Naming Changes

| From | To | File |
|------|----|------|
| `workshopAuth` | `auth` | `apps/web/app/lib/firebase.client.ts` |
| `ensureWorkshopUser` | `ensureUser` | `apps/web/app/lib/firebase.client.ts` |
| `resetWorkshopUserBootstrap` | `resetAuthBootstrap` | `apps/web/app/lib/firebase.client.ts` |
| `useWorkshopAuth` | `useAuth` | moved → `apps/web/app/features/auth/useAuth.ts` |
| `WorkshopAuthError` | `AuthError` | `apps/web/app/features/auth/useAuth.ts` |
| `WorkshopAuthStatus` | `AuthStatus` | `apps/web/app/features/auth/useAuth.ts` |
| `WorkshopAuth` (interface) | `AuthState` | `apps/web/app/features/auth/useAuth.ts` |
| `WorkshopAuthBadge` | removed → `AccountMenu` + `Callout` | `apps/web/app/features/workshop/WorkshopAuthBadge.tsx` deleted |

Unchanged: `workshopDb` (Firestore handle), `firebase-workspace-store.ts`,
`firebase-workspace-store.client.ts`'s `liveUid` (updates only its import to
`ensureUser`).

## Modules

### `apps/web/app/features/auth/useAuth.ts` (moved + renamed)

Same behavior as `useWorkshopAuth`, renamed. Interface:

```ts
export class AuthError extends Data.TaggedError("AuthError")<{
  readonly cause?: unknown;
  readonly message: string;
}> {}

export type AuthStatus = "anonymous" | "loading" | "signed-in";

export interface AuthState {
  readonly emailLinkSent: boolean;
  readonly error: null | AuthError;
  readonly linkGoogle: () => void;
  readonly sendEmailLink: (email: string) => void;
  readonly signOutUser: () => void;
  readonly status: AuthStatus;
  readonly user: null | User;
}

export function useAuth(): AuthState;
```

The email-link `url` becomes `${window.location.origin}/account`.

### `apps/web/app/features/auth/AccountMenu.tsx` (header control)

- `status === "loading"` → a compact `Skeleton` (avatar-sized), **not** a
  `PageSpinner`.
- `status === "anonymous"` → `Button` `variant="ghost"` "Sign in" linking to
  `/account`.
- `status === "signed-in"` → a `Link` to `/account` showing the truncated email.
- No sign-out in the header (lives on `/account`).

### `apps/web/app/routes/account.tsx` (thin identity page)

Client-rendered (no loader; auth state is client-side). Uses `useAuth()`.

- `loading` → `Skeleton`.
- `anonymous` → a `Callout` explaining the guest workspace, then a "Sign in with
  Google" `Button isLoading`, and an email-link `Field` (`Input` + submit
  `Button`). `AuthError` renders in a `Callout` `variant="error"`.
- `signed-in` → email + provider summary, a "Sign out" `Button` with
  `isLoading`, and a link back to the Workshop.

### `apps/web/app/routes/toolbelt.workshop._index.tsx`

Replace `<WorkshopAuthBadge/>` with a `Callout` (info) when `status ===
"anonymous"`: "Guest workspace — sign in to keep your decks on every device."
plus a "Sign in" `Button` to `/account`. Signed-in state adds nothing here.

### `apps/web/app/root.tsx`

Render `<AccountMenu/>` in the header (desktop, next to `NavItems`) and in
`MobileNav`. It is a single compact control, so it sits in the header row on
all breakpoints.

## Copy Fixes

- `toolbelt.workshop._index.tsx` `meta` description: "Local-first — nothing
  leaves your browser." → "Save your decks and review pasted PTCG Live game
  logs. Works offline, syncs across devices."

## Errors

| Failure | Type | Behavior |
|---------|------|----------|
| Anonymous sign-in fails | `AuthError` | `Callout` on `/account` |
| Google link fails (incl. `credential-already-in-use`) | `AuthError` | `Callout`; existing fallback to `signInWithCredential` preserved |
| Email-link rejected (`email-already-in-use`) | `AuthError` | `Callout`; existing fallback to `signInWithEmailLink` preserved |

## Testing

- `useAuth`: port the existing auth behavior; no logic change, so coverage is
  the rename + the `/account` redirect URL.
- `AccountMenu`: vitest with a mocked `useAuth` — skeleton on loading, "Sign in"
  on anonymous, email link on signed-in.
- `/account` route: vitest states (loading/anonymous/signed-in/error), E2E via
  Firestore emulator (sign-in → header shows email → sign-out returns to guest).

## Task Shape (for writing-plans)

1. Rename `firebase.client.ts` exports (`auth`, `ensureUser`,
   `resetAuthBootstrap`); update `firebase-workspace-store.client.ts` import.
2. Move + rename `useWorkshopAuth` → `features/auth/useAuth.ts`; delete
   `WorkshopAuthBadge.tsx`.
3. Add `features/auth/AccountMenu.tsx`; wire into `root.tsx` header + mobile.
4. Add `routes/account.tsx`; update email-link redirect URL.
5. Swap `WorkshopAuthBadge` for `Callout` on the Workshop index; fix its `meta`.
6. Update `docs/INDEX.md` auth row ("Auth ⭕ Planned" → build status).
7. Tests for `AccountMenu` + `/account`; run `pnpm lint`, `pnpm typecheck`,
   `pnpm test`, and the workshop E2E against the emulator.
