# App Shell & Auth Hygiene Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make auth visible and site-wide — a global header account control, a thin `/account` identity page, and de-slopped auth naming/copy — without changing auth behavior.

**Architecture:** Rename the Firebase auth client exports off their `workshop` leak, move the auth hook out of `features/workshop/` into `features/auth/`, add a compact header `AccountMenu` and an `/account` route, and replace the buried `WorkshopAuthBadge` with a `Callout`. All UI is composed from `@pokedojo/ui` primitives; the existing anonymous-first auth flow (ADR 0007) is reused unchanged except for the email-link redirect target.

**Tech Stack:** React Router v7 (SSR), Effect-TS 3.21.2, Firebase Auth/Firestore (client), `@pokedojo/ui` primitives, Vitest + Testing Library.

---

## File Structure

| File | Action | Responsibility |
|------|--------|----------------|
| `apps/web/app/lib/firebase.client.ts` | Modify | Rename auth singletons (`auth`, `ensureUser`, `resetAuthBootstrap`); keep `workshopDb` |
| `apps/web/app/lib/firebase.client.test.ts` | Modify | Rename test references |
| `apps/web/app/lib/firebase-workspace-store.client.ts` | Modify | Import `ensureUser` |
| `apps/web/app/features/workshop/useWorkshopUid.ts` | Modify | Import `auth` |
| `apps/web/app/features/auth/useAuth.ts` | Create | Auth hook (renamed `useWorkshopAuth` + `pending` flag) |
| `apps/web/app/features/auth/useAuth.test.ts` | Create | Hook tests (renamed from `useWorkshopAuth.test.ts`) |
| `apps/web/app/features/workshop/useWorkshopAuth.ts` | Delete | Superseded by `useAuth.ts` |
| `apps/web/app/features/workshop/useWorkshopAuth.test.ts` | Delete | Superseded |
| `apps/web/app/features/workshop/WorkshopAuthBadge.tsx` | Delete | Superseded by `AccountMenu` + `Callout` |
| `apps/web/app/features/auth/AccountMenu.tsx` | Create | Compact header control |
| `apps/web/app/features/auth/AccountMenu.test.tsx` | Create | Header control tests |
| `apps/web/app/routes/account.tsx` | Create | Thin identity page |
| `apps/web/app/routes/account.test.tsx` | Create | Page tests |
| `apps/web/app/root.tsx` | Modify | Render `AccountMenu` in header + mobile nav |
| `apps/web/app/routes/toolbelt.workshop._index.tsx` | Modify | Swap badge for `Callout`, fix `meta` copy |
| `docs/INDEX.md` | Modify | Auth feature-status row |

---

## Task 1: Rename the Firebase auth client exports

**Files:**
- Modify: `apps/web/app/lib/firebase.client.ts`
- Modify: `apps/web/app/lib/firebase.client.test.ts`
- Modify: `apps/web/app/lib/firebase-workspace-store.client.ts`
- Modify: `apps/web/app/features/workshop/useWorkshopUid.ts`
- Modify: `apps/web/app/features/workshop/useWorkshopAuth.ts` (imports only — keep its name for now)

- [ ] **Step 1: Rename exports in `firebase.client.ts`**

Replace the file content with:

```ts
import type { User } from "firebase/auth";

import { getApps, initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth, signInAnonymously } from "firebase/auth";
import {
  connectFirestoreEmulator,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from "firebase/firestore";

/**
 * Client-only Firebase singletons (auth + Workshop storage).
 *
 * The `.client.ts` suffix keeps this module (and its IndexedDB-backed
 * persistent cache) out of the server bundle. Config values are public
 * by design — isolation is enforced by firestore.rules, not secrecy.
 */

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
};

const existing = getApps();
const app = existing.length > 0 ? existing[0] : initializeApp(firebaseConfig);

export const auth = getAuth(app);

export const workshopDb = initializeFirestore(app, {
  localCache: persistentLocalCache({
    tabManager: persistentMultipleTabManager(),
  }),
});

if (import.meta.env.VITE_FIREBASE_EMULATOR === "1") {
  connectAuthEmulator(auth, "http://127.0.0.1:9099", {
    disableWarnings: true,
  });
  connectFirestoreEmulator(workshopDb, "127.0.0.1", 8080);
}

let bootstrap: null | Promise<User> = null;

/**
 * Resolves the current user.
 *
 * Both the auth hook and the workspace store layer need a uid on first
 * paint. Each calling `signInAnonymously` independently races and mints
 * two anonymous users — the store would then write into a workspace the
 * account control never links. Sharing one promise makes the bootstrap
 * single-flight.
 *
 * Once auth has a user, always return that one: after an anonymous guest
 * signs in, a memoized guest would keep the store pointed at the abandoned
 * guest workspace and the visitor's real decks would look missing.
 */
export function ensureUser(): Promise<User> {
  const current = auth.currentUser;
  if (current !== null) return Promise.resolve(current);
  bootstrap ??= auth
    .authStateReady()
    .then(
      () =>
        auth.currentUser ??
        signInAnonymously(auth).then((credential) => credential.user),
    );
  return bootstrap;
}

/** Clears the memoized bootstrap so the next call re-resolves (used on sign-out). */
export function resetAuthBootstrap(): void {
  bootstrap = null;
}
```

- [ ] **Step 2: Update `firebase.client.test.ts`**

Apply these replacements:

`describe("ensureWorkshopUser", () => {` → `describe("ensureUser", () => {`

`const { ensureWorkshopUser } = await import("./firebase.client");` (both occurrences) → `const { ensureUser } = await import("./firebase.client");`

`const first = ensureWorkshopUser();` → `const first = ensureUser();`
`const second = ensureWorkshopUser();` → `const second = ensureUser();`
`const guest = await ensureWorkshopUser();` → `const guest = await ensureUser();`
`const current = await ensureWorkshopUser();` → `const current = await ensureUser();`

- [ ] **Step 3: Update `firebase-workspace-store.client.ts`**

```ts
import { ensureUser, workshopDb } from "./firebase.client";
```

and inside `liveUid`:

```ts
  try: () => ensureUser().then((user) => user.uid),
```

- [ ] **Step 4: Update `useWorkshopUid.ts`**

Replace the file content with:

```ts
import { onAuthStateChanged } from "firebase/auth";
import { useEffect, useState } from "react";

import { auth } from "~/lib/firebase.client";

/**
 * The uid whose workspace is currently being read, or null before auth
 * resolves. Side-effect free on purpose: `useAuth` owns sign-in, and
 * rendering it twice would run the email-link completion twice.
 *
 * Screens depend on this so that signing in re-reads the workspace —
 * otherwise a guest who signs in keeps looking at the empty guest data.
 */
export function useWorkshopUid(): null | string {
  // Must not read `auth` during render: the module is client-only, so it is
  // undefined while server-rendering. The effect fills this in.
  const [uid, setUid] = useState<null | string>(null);

  useEffect(
    () =>
      onAuthStateChanged(auth, (user) => {
        setUid(user?.uid ?? null);
      }),
    [],
  );

  return uid;
}
```

- [ ] **Step 5: Update `useWorkshopAuth.ts` import block (keep its name for now)**

Replace its imports:

```ts
import {
  ensureUser,
  resetAuthBootstrap,
  auth,
} from "~/lib/firebase.client";
```

and, within the file, replace every remaining reference `workshopAuth` → `auth`, `ensureWorkshopUser()` → `ensureUser()`, `resetWorkshopUserBootstrap()` → `resetAuthBootstrap()`.

- [ ] **Step 6: Verify**

Run: `pnpm --filter web typecheck && pnpm --filter web test`
Expected: PASS. All references to the old names are gone.

- [ ] **Step 7: Commit**

```bash
git add apps/web/app/lib/firebase.client.ts apps/web/app/lib/firebase.client.test.ts apps/web/app/lib/firebase-workspace-store.client.ts apps/web/app/features/workshop/useWorkshopUid.ts apps/web/app/features/workshop/useWorkshopAuth.ts
git commit -m "refactor(web): generalize firebase auth client naming"
```

---

## Task 2: Move the auth hook to `features/auth` (rename + `pending` flag + redirect)

**Files:**
- Create: `apps/web/app/features/auth/useAuth.ts`
- Create: `apps/web/app/features/auth/useAuth.test.ts`
- Delete: `apps/web/app/features/workshop/useWorkshopAuth.ts`
- Delete: `apps/web/app/features/workshop/useWorkshopAuth.test.ts`
- Delete: `apps/web/app/features/workshop/WorkshopAuthBadge.tsx`
- Modify: `apps/web/app/routes/toolbelt.workshop._index.tsx`

- [ ] **Step 1: Create `apps/web/app/features/auth/useAuth.ts`**

```ts
import type { User } from "firebase/auth";

import { Data, Effect } from "effect";
import { FirebaseError } from "firebase/app";
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  isSignInWithEmailLink,
  linkWithCredential,
  linkWithPopup,
  onAuthStateChanged,
  sendSignInLinkToEmail,
  signInWithCredential,
  signInWithEmailLink,
  signInWithPopup,
  signOut,
} from "firebase/auth";
import { useCallback, useEffect, useState } from "react";

import { auth, ensureUser, resetAuthBootstrap } from "~/lib/firebase.client";

export class AuthError extends Data.TaggedError("AuthError")<{
  readonly cause?: unknown;
  readonly message: string;
}> {}

const EMAIL_FOR_LINK_KEY = "pokedojo-workshop-email-for-link";

/** Firebase codes meaning "this identity already belongs to another user". */
const LINK_REJECTED_CODES = new Set([
  "auth/credential-already-in-use",
  "auth/email-already-in-use",
]);

export interface AuthState {
  readonly emailLinkSent: boolean;
  readonly error: null | AuthError;
  readonly linkGoogle: () => void;
  readonly pending: boolean;
  readonly sendEmailLink: (email: string) => void;
  readonly signOutUser: () => void;
  readonly status: AuthStatus;
  readonly user: null | User;
}

export type AuthStatus = "anonymous" | "loading" | "signed-in";

/**
 * Site-wide auth state. Anonymous-first: any visitor without a session gets
 * an anonymous account (same uid the workspace store writes under). Linking
 * Google or an email link upgrades the account in place — the uid, and
 * therefore the workspace, is preserved.
 */
export function useAuth(): AuthState {
  const [user, setUser] = useState<null | User>(null);
  const [error, setError] = useState<null | AuthError>(null);
  const [emailLinkSent, setEmailLinkSent] = useState(false);
  const [pending, setPending] = useState(false);

  const run = useCallback((effect: Effect.Effect<unknown, AuthError>) => {
    setPending(true);
    void Effect.runPromise(
      effect.pipe(
        Effect.match({
          onFailure: (failure) => setError(failure),
          onSuccess: () => undefined,
        }),
      ),
    ).finally(() => {
      setPending(false);
    });
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (next) => {
      setUser(next);
      if (next === null) {
        run(authAction(() => ensureUser(), "anonymous sign-in failed"));
      }
    });
    return unsubscribe;
  }, [run]);

  useEffect(() => {
    if (!isSignInWithEmailLink(auth, window.location.href)) return;
    const email = window.localStorage.getItem(EMAIL_FOR_LINK_KEY);
    if (email === null) return;
    // Resolve the bootstrap first: on a cold load `currentUser` is still
    // null here, and skipping the wait would sign the visitor into a brand
    // new account instead of upgrading their guest workspace in place.
    const complete = authAction(async () => {
      const current = await ensureUser();
      if (current.isAnonymous) {
        return await linkWithCredential(
          current,
          EmailAuthProvider.credentialWithLink(email, window.location.href),
        );
      }
      return await signInWithEmailLink(auth, email, window.location.href);
    }, "completing email sign-in failed");
    run(
      complete.pipe(
        Effect.catchAll((failure) => {
          // The anonymous bootstrap runs on page load, so every sign-in from
          // a fresh browser attempts a link first. When the email already
          // owns an account the link is rejected — sign into it instead of
          // leaving the visitor stranded as a guest. Firebase reports this
          // as email-already-in-use (server EMAIL_EXISTS) for an email-link
          // credential, and credential-already-in-use for OAuth ones.
          if (
            failure.cause instanceof FirebaseError &&
            LINK_REJECTED_CODES.has(failure.cause.code)
          ) {
            return authAction(
              () => signInWithEmailLink(auth, email, window.location.href),
              "completing email sign-in failed",
            );
          }
          return Effect.fail(failure);
        }),
        Effect.tap(() =>
          Effect.sync(() => {
            window.localStorage.removeItem(EMAIL_FOR_LINK_KEY);
          }),
        ),
      ),
    );
  }, [run]);

  const linkGoogle = useCallback(() => {
    setError(null);
    const provider = new GoogleAuthProvider();
    const current = auth.currentUser;
    const attempt = current?.isAnonymous
      ? authAction(() => linkWithPopup(current, provider), "Google sign-in failed")
      : authAction(() => signInWithPopup(auth, provider), "Google sign-in failed");
    run(
      attempt.pipe(
        Effect.catchAll((failure) => {
          // Linking fails when the Google account already owns another user;
          // fall back to signing in as that user instead.
          if (
            failure.cause instanceof FirebaseError &&
            failure.cause.code === "auth/credential-already-in-use"
          ) {
            const credential = GoogleAuthProvider.credentialFromError(failure.cause);
            if (credential !== null) {
              return authAction(
                () => signInWithCredential(auth, credential),
                "Google sign-in failed",
              );
            }
          }
          return Effect.fail(failure);
        }),
      ),
    );
  }, [run]);

  const sendEmailLink = useCallback(
    (email: string) => {
      setError(null);
      run(
        authAction(
          () =>
            sendSignInLinkToEmail(auth, email, {
              handleCodeInApp: true,
              url: `${window.location.origin}/account`,
            }),
          "sending sign-in link failed",
        ).pipe(
          Effect.tap(() =>
            Effect.sync(() => {
              window.localStorage.setItem(EMAIL_FOR_LINK_KEY, email);
              setEmailLinkSent(true);
            }),
          ),
        ),
      );
    },
    [run],
  );

  const signOutUser = useCallback(() => {
    setError(null);
    resetAuthBootstrap();
    run(authAction(() => signOut(auth), "sign-out failed"));
  }, [run]);

  const status: AuthStatus =
    user === null ? "loading" : user.isAnonymous ? "anonymous" : "signed-in";

  return {
    emailLinkSent,
    error,
    linkGoogle,
    pending,
    sendEmailLink,
    signOutUser,
    status,
    user,
  };
}

function authAction<A>(run: () => Promise<A>, message: string) {
  return Effect.tryPromise({
    catch: (cause) => new AuthError({ cause, message }),
    try: run,
  });
}
```

- [ ] **Step 2: Create `apps/web/app/features/auth/useAuth.test.ts`**

Copy `apps/web/app/features/workshop/useWorkshopAuth.test.ts`, then apply:

- `import { ensureWorkshopUser } from "~/lib/firebase.client";` → `import { ensureUser } from "~/lib/firebase.client";`
- `import { useWorkshopAuth } from "./useWorkshopAuth";` → `import { useAuth } from "./useAuth";`
- In the `vi.mock("~/lib/firebase.client", ...)` factory, rename the keys/values:
  ```ts
  vi.mock("~/lib/firebase.client", () => ({
    ensureUser: vi.fn(() => Promise.resolve({ isAnonymous: true, uid: "u1" })),
    resetAuthBootstrap: vi.fn(),
    auth: { currentUser: null },
  }));
  ```
- `vi.mocked(ensureWorkshopUser)` → `vi.mocked(ensureUser)` (all occurrences)
- `useWorkshopAuth()` → `useAuth()` (all occurrences)
- `describe("useWorkshopAuth", ...)` → `describe("useAuth", ...)`
- `describe("useWorkshopAuth email link completion", ...)` → `describe("useAuth email link completion", ...)`

- [ ] **Step 3: Delete the old hook, its test, and the badge**

```bash
git rm apps/web/app/features/workshop/useWorkshopAuth.ts apps/web/app/features/workshop/useWorkshopAuth.test.ts apps/web/app/features/workshop/WorkshopAuthBadge.tsx
```

- [ ] **Step 4: Update `toolbelt.workshop._index.tsx` (swap badge → Callout, fix copy)**

Replace the import block:

```tsx
import { Button, Callout, ConfirmDialog, EmptyState, Input, PageSpinner } from "@pokedojo/ui";
import { Hammer, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";

import { useAuth } from "~/features/auth/useAuth";
import {
  createDeckAction,
  deleteDeckAction,
  listDecksAction,
} from "~/features/workshop/actions";
import { ImportExportButtons } from "~/features/workshop/ImportExportButtons";
import { useWorkshopUid } from "~/features/workshop/useWorkshopUid";
import { buildMeta, SITE_URL } from "~/lib/meta";
import { useNotify } from "~/lib/notify";
```

(removes the `WorkshopAuthBadge` import; adds `Callout` and `useAuth`).

Replace the `meta` description:

```tsx
    description: "Save your Pokémon TCG decks and review pasted game logs. Works offline, syncs across devices.",
```

Add `const { status } = useAuth();` after `const notify = useNotify();`.

Replace:

```tsx
        <div className="mt-4">
          <WorkshopAuthBadge />
        </div>
```

with:

```tsx
        {status === "anonymous" ? (
          <Callout className="mt-4" title="Guest workspace">
            <span>
              Sign in to keep your decks and games on every device.{" "}
              <Link className="font-medium text-brand hover:underline" to="/account">
                Sign in
              </Link>
            </span>
          </Callout>
        ) : null}
```

- [ ] **Step 5: Verify**

Run: `pnpm --filter web typecheck && pnpm --filter web test`
Expected: PASS. `useAuth.test.ts` green; no remaining `useWorkshopAuth`/`WorkshopAuthBadge`/`ensureWorkshopUser` references.

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "refactor(web): promote workshop auth to site-wide useAuth"
```

---

## Task 3: Add the header `AccountMenu`

**Files:**
- Create: `apps/web/app/features/auth/AccountMenu.tsx`
- Create: `apps/web/app/features/auth/AccountMenu.test.tsx`

- [ ] **Step 1: Write the failing test `AccountMenu.test.tsx`**

```tsx
import { render, screen } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AccountMenu } from "./AccountMenu";

const useAuthMock = vi.fn();

vi.mock("./useAuth", () => ({
  useAuth: () => useAuthMock(),
}));

function state(status: "anonymous" | "loading" | "signed-in") {
  const base = Object.assign(Object.create(null), {
    emailLinkSent: false,
    error: null,
    linkGoogle: () => undefined,
    pending: false,
    sendEmailLink: () => undefined,
    signOutUser: () => undefined,
    user: null,
  });
  if (status === "signed-in") {
    base.user = Object.assign(Object.create(null), { email: "trainer@example.com" });
  }
  base.status = status;
  return base;
}

describe("AccountMenu", () => {
  beforeEach(() => {
    useAuthMock.mockReset();
  });

  it("renders a compact placeholder while auth is loading", () => {
    useAuthMock.mockReturnValue(state("loading"));
    const Stub = createRoutesStub([{ Component: AccountMenu, path: "/" }]);
    render(<Stub />);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("links to /account to sign in when anonymous", () => {
    useAuthMock.mockReturnValue(state("anonymous"));
    const Stub = createRoutesStub([{ Component: AccountMenu, path: "/" }]);
    render(<Stub />);
    expect(screen.getByRole("link", { name: /sign in/i })).toHaveAttribute("href", "/account");
  });

  it("shows the email linking to /account when signed in", () => {
    useAuthMock.mockReturnValue(state("signed-in"));
    const Stub = createRoutesStub([{ Component: AccountMenu, path: "/" }]);
    render(<Stub />);
    expect(screen.getByRole("link", { name: /trainer@example.com/i })).toHaveAttribute(
      "href",
      "/account",
    );
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm --filter web test AccountMenu`
Expected: FAIL — `./AccountMenu` cannot be resolved (module does not exist yet).

- [ ] **Step 3: Create `AccountMenu.tsx`**

```tsx
import { Skeleton } from "@pokedojo/ui";
import { Link } from "react-router";

import { useAuth } from "./useAuth";

/**
 * Compact global account control. Loading shows a small skeleton (never a
 * page spinner); anonymous shows a "Sign in" link; signed-in shows the email.
 * All flows live on /account.
 */
export function AccountMenu() {
  const { status, user } = useAuth();

  if (status === "loading") {
    return <Skeleton className="h-8 w-20" />;
  }

  const label = status === "anonymous" ? "Sign in" : (user?.email ?? "Account");

  return (
    <Link
      className="text-sm font-medium text-content-subtle hover:text-foreground transition-colors"
      to="/account"
    >
      {label}
    </Link>
  );
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm --filter web test AccountMenu`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/app/features/auth/AccountMenu.tsx apps/web/app/features/auth/AccountMenu.test.tsx
git commit -m "feat(web): add header AccountMenu"
```

---

## Task 4: Wire `AccountMenu` into the shell

**Files:**
- Modify: `apps/web/app/root.tsx`

- [ ] **Step 1: Import `AccountMenu`**

Add after the existing `~/lib/feature-flags.server` import:

```tsx
import { AccountMenu } from "~/features/auth/AccountMenu";
```

- [ ] **Step 2: Render in the desktop nav**

Replace:

```tsx
              <div className="hidden gap-8 items-center text-sm font-medium md:flex">
                <NavItems />
              </div>
```

with:

```tsx
              <div className="hidden gap-8 items-center text-sm font-medium md:flex">
                <NavItems />
                <AccountMenu />
              </div>
```

- [ ] **Step 3: Render in the mobile nav**

Inside `MobileNav`, replace:

```tsx
            {navItems.map((item) => (
              <NavLink
                className={({ isActive }) =>
                  isActive ? "text-brand font-semibold" : "text-content-subtle hover:text-foreground transition-colors"
                }
                key={item.to}
                onClick={() => setOpen(false)}
                to={item.to}
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
```

with:

```tsx
            {navItems.map((item) => (
              <NavLink
                className={({ isActive }) =>
                  isActive ? "text-brand font-semibold" : "text-content-subtle hover:text-foreground transition-colors"
                }
                key={item.to}
                onClick={() => setOpen(false)}
                to={item.to}
              >
                {item.label}
              </NavLink>
            ))}
            <AccountMenu />
          </nav>
```

- [ ] **Step 4: Verify (including the SSR build)**

Run: `pnpm --filter web typecheck && pnpm --filter web build`
Expected: PASS. The build confirms the client-only `firebase.client` import through `AccountMenu` still SSR-compiles (the same mechanism the Workshop routes already rely on).

- [ ] **Step 5: Commit**

```bash
git add apps/web/app/root.tsx
git commit -m "feat(web): render AccountMenu in header and mobile nav"
```

---

## Task 5: Add the `/account` page

**Files:**
- Create: `apps/web/app/routes/account.tsx`
- Create: `apps/web/app/routes/account.test.tsx`

- [ ] **Step 1: Write the failing test `account.test.tsx`**

```tsx
import { render, screen } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import Account from "./account";

const useAuthMock = vi.fn();

vi.mock("~/features/auth/useAuth", () => ({
  useAuth: () => useAuthMock(),
}));

function state(status: "anonymous" | "loading" | "signed-in", overrides?: Record<string, unknown>) {
  const base = Object.assign(Object.create(null), {
    emailLinkSent: false,
    error: null,
    linkGoogle: () => undefined,
    pending: false,
    sendEmailLink: () => undefined,
    signOutUser: () => undefined,
    user: null,
    ...overrides,
  });
  if (status === "signed-in" && base.user === null) {
    base.user = Object.assign(Object.create(null), { email: "trainer@example.com" });
  }
  base.status = status;
  return base;
}

describe("Account page", () => {
  beforeEach(() => {
    useAuthMock.mockReset();
  });

  it("shows the guest sign-in options when anonymous", () => {
    useAuthMock.mockReturnValue(state("anonymous"));
    const Stub = createRoutesStub([{ Component: Account, path: "/account" }]);
    render(<Stub />);
    expect(screen.getByRole("button", { name: /sign in with google/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/email me a sign-in link/i)).toBeInTheDocument();
  });

  it("shows the email and sign-out when signed in", () => {
    useAuthMock.mockReturnValue(state("signed-in"));
    const Stub = createRoutesStub([{ Component: Account, path: "/account" }]);
    render(<Stub />);
    expect(screen.getByText(/trainer@example.com/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /sign out/i })).toBeInTheDocument();
  });

  it("surfaces a sign-in error", () => {
    useAuthMock.mockReturnValue(
      state("anonymous", {
        error: Object.assign(Object.create(null), { message: "Google sign-in failed" }),
      }),
    );
    const Stub = createRoutesStub([{ Component: Account, path: "/account" }]);
    render(<Stub />);
    expect(screen.getByText(/google sign-in failed/i)).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `pnpm --filter web test "routes/account"`
Expected: FAIL — `./account` cannot be resolved (route module does not exist yet).

- [ ] **Step 3: Create `routes/account.tsx`**

```tsx
import { Button, Callout, Field, Input, PageSpinner } from "@pokedojo/ui";
import { LogIn, LogOut, Mail } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";

import { useAuth } from "~/features/auth/useAuth";
import { buildMeta, SITE_URL } from "~/lib/meta";

export function meta() {
  return buildMeta({
    description: "Manage your PokeDojo account and keep your decks on every device.",
    title: "Account",
    url: `${SITE_URL}/account`,
  });
}

export default function Account() {
  const { emailLinkSent, error, linkGoogle, pending, sendEmailLink, signOutUser, status, user } =
    useAuth();
  const [email, setEmail] = useState("");

  return (
    <div className="container mx-auto px-6 py-12 max-w-2xl">
      <h1 className="text-3xl font-bold tracking-tight">Account</h1>

      {status === "loading" ? (
        <PageSpinner label="Loading account…" />
      ) : status === "anonymous" ? (
        <div className="mt-6 space-y-4">
          <Callout title="Guest workspace">
            You're browsing as a guest. Sign in to keep your decks and games on
            every device.
          </Callout>
          <Button isLoading={pending} onClick={linkGoogle} type="button" variant="brand">
            <LogIn className="mr-2 h-4 w-4" />
            Sign in with Google
          </Button>
          {emailLinkSent ? (
            <Callout variant="positive">Link sent — check your inbox.</Callout>
          ) : (
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (email.trim().length > 0) sendEmailLink(email.trim());
              }}
            >
              <Field htmlFor="signin-email" label="Email me a sign-in link">
                <Input
                  id="signin-email"
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  type="email"
                  value={email}
                />
              </Field>
              <Button isLoading={pending} type="submit" variant="secondary">
                <Mail className="mr-2 h-4 w-4" />
                Send link
              </Button>
            </form>
          )}
        </div>
      ) : (
        <div className="mt-6 space-y-4">
          <Callout title="Signed in" variant="positive">
            {user?.email ?? "You're signed in."}
          </Callout>
          <div className="flex flex-wrap items-center gap-4">
            <Button isLoading={pending} onClick={signOutUser} type="button" variant="secondary">
              <LogOut className="mr-2 h-4 w-4" />
              Sign out
            </Button>
            <Link className="text-sm text-brand hover:underline" to="/toolbelt/workshop">
              Open your Deck Workshop →
            </Link>
          </div>
        </div>
      )}

      {error !== null ? (
        <div className="mt-4">
          <Callout title="Sign-in failed" variant="critical">
            {error.message}
          </Callout>
        </div>
      ) : null}
    </div>
  );
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `pnpm --filter web test account`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/app/routes/account.tsx apps/web/app/routes/account.test.tsx
git commit -m "feat(web): add account identity page"
```

---

## Task 6: Update `docs/INDEX.md` auth row

**Files:**
- Modify: `docs/INDEX.md`

- [ ] **Step 1: Update the feature-status row**

Replace:

```
| Auth (Google Identity) | ⭕ Planned | — |
```

with:

```
| Auth (anonymous-first, account page) | 🟢 Built | [ADR 0007](adr/0007-firebase-client-writes-for-workspaces.md) |
```

- [ ] **Step 2: Commit**

```bash
git add docs/INDEX.md
git commit -m "docs: mark account/auth surface as built"
```

---

## Task 7: Full verification

- [ ] **Step 1: Lint, typecheck, and test the whole repo**

Run: `pnpm lint && pnpm typecheck && pnpm test`
Expected: PASS (no new violations; the `AccountMenu`/`account`/`useAuth` tests green).

- [ ] **Step 2: Manual E2E smoke (Firestore emulator)**

Run the dev server + emulator, then confirm: header shows "Sign in" as a guest → click → `/account` renders the Google + email-link flows → sign out → "Sign in" returns. The Workshop index shows the "Guest workspace" `Callout` (no more page-spinner-in-a-card).

- [ ] **Step 3: Commit any stragglers**

```bash
git status
git add -A && git commit -m "chore(web): final verification for app-shell auth hygiene"
```
