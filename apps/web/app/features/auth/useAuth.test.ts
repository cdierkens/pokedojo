import type { User } from "firebase/auth";

import { act, renderHook, waitFor } from "@testing-library/react";
import { Effect } from "effect";
import { FirebaseError } from "firebase/app";
import {
  GoogleAuthProvider,
  isSignInWithEmailLink,
  linkWithCredential,
  linkWithPopup,
  onAuthStateChanged,
  onIdTokenChanged,
  signInWithCredential,
  signInWithEmailLink,
  signOut,
} from "firebase/auth";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ensureUser } from "~/lib/firebase.client";

import { clearSessionCookie, SessionSyncError, syncSessionCookie } from "./session-sync.client";
import { resetEmailLinkCompletion, useAuth } from "./useAuth";

// The mocked module's `auth` export is a plain object, not the real
// (read-only-typed) Firebase `Auth`, so tests can freely reassign
// `currentUser` on it to simulate an anonymous vs. linked session.
// vi.hoisted is required because vi.mock factories run before module-level
// const declarations.
const { mockAuth } = vi.hoisted(() => {
  const state: { currentUser: null | User } = { currentUser: null };
  return { mockAuth: state };
});

vi.mock("~/lib/firebase.client", () => ({
  auth: mockAuth,
  ensureUser: vi.fn(() => Promise.resolve({ isAnonymous: true, uid: "u1" })),
  resetAuthBootstrap: vi.fn(),
}));

vi.mock("./session-sync.client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./session-sync.client")>()),
  clearSessionCookie: vi.fn(() => Effect.void),
  syncSessionCookie: vi.fn(() => Effect.void),
}));

vi.mock("firebase/auth", () => ({
  EmailAuthProvider: { credentialWithLink: vi.fn() },
  GoogleAuthProvider: class MockGoogleAuthProvider {
    static credentialFromError = vi.fn(() => null);
  },
  isSignInWithEmailLink: vi.fn(() => false),
  linkWithCredential: vi.fn(),
  linkWithPopup: vi.fn(),
  onAuthStateChanged: vi.fn(() => () => undefined),
  onIdTokenChanged: vi.fn(() => () => undefined),
  sendSignInLinkToEmail: vi.fn(() => Promise.resolve()),
  signInAnonymously: vi.fn(() => Promise.resolve({})),
  signInWithCredential: vi.fn(),
  signInWithEmailLink: vi.fn(),
  signInWithPopup: vi.fn(),
  signOut: vi.fn(() => Promise.resolve()),
}));

function makeUser(isAnonymous: boolean): User {
  // Object.create(null) is `any`, letting us build a structural stand-in
  // without a type assertion (repo bans `as`).
  return Object.assign(Object.create(null), { isAnonymous, uid: "u1" });
}

describe("useAuth", () => {
  beforeEach(() => {
    vi.mocked(onAuthStateChanged).mockClear();
    vi.mocked(onIdTokenChanged).mockClear();
    vi.mocked(ensureUser).mockClear();
    vi.mocked(syncSessionCookie).mockClear();
    vi.mocked(clearSessionCookie).mockClear();
    vi.mocked(signOut).mockClear();
  });

  afterEach(() => {
    vi.mocked(isSignInWithEmailLink).mockReturnValue(false);
    resetEmailLinkCompletion();
    window.localStorage.clear();
  });

  it("starts in loading status", () => {
    const { result } = renderHook(() => useAuth());
    expect(result.current.status).toBe("loading");
  });

  it("bootstraps an anonymous session once when auth state is null", async () => {
    renderHook(() => useAuth());
    const subscriber = vi.mocked(onAuthStateChanged).mock.calls[0][1];
    await act(async () => {
      if (typeof subscriber === "function") subscriber(null);
    });
    await waitFor(() => {
      expect(vi.mocked(ensureUser)).toHaveBeenCalledTimes(1);
    });
  });

  it("falls back to anonymous status when anonymous sign-in fails", async () => {
    vi.mocked(ensureUser).mockRejectedValueOnce(new Error("offline"));
    const { result } = renderHook(() => useAuth());
    const subscriber = vi.mocked(onAuthStateChanged).mock.calls[0][1];
    await act(async () => {
      if (typeof subscriber === "function") subscriber(null);
    });

    await waitFor(() => {
      expect(result.current.error?.message).toBe("anonymous sign-in failed");
    });
    expect(result.current.status).toBe("anonymous");
  });

  it("reports anonymous status for an anonymous user", async () => {
    const { result } = renderHook(() => useAuth());
    const subscriber = vi.mocked(onAuthStateChanged).mock.calls[0][1];
    await act(async () => {
      if (typeof subscriber === "function") subscriber(makeUser(true));
    });
    expect(result.current.status).toBe("anonymous");
  });

  it("reports signed-in status for a linked user", async () => {
    const { result } = renderHook(() => useAuth());
    const subscriber = vi.mocked(onAuthStateChanged).mock.calls[0][1];
    await act(async () => {
      if (typeof subscriber === "function") subscriber(makeUser(false));
    });
    expect(result.current.status).toBe("signed-in");
  });
});

describe("useAuth email link completion", () => {
  beforeEach(() => {
    resetEmailLinkCompletion();
    vi.mocked(linkWithCredential).mockReset();
    vi.mocked(signInWithEmailLink).mockReset();
    // Reset drops the implementation; these must return promises.
    vi.mocked(linkWithCredential).mockResolvedValue(Object.create(null));
    vi.mocked(signInWithEmailLink).mockResolvedValue(Object.create(null));
    vi.mocked(isSignInWithEmailLink).mockReturnValue(true);
    window.localStorage.setItem("pokedojo-workshop-email-for-link", "me@example.com");
  });

  it("upgrades the guest workspace in place instead of creating a new account", async () => {
    // Regression: `currentUser` is still null on a cold load, so the hook
    // must await the bootstrap before choosing link-vs-signin.
    vi.mocked(ensureUser).mockResolvedValue(makeUser(true));
    const { result } = renderHook(() => useAuth());
    await waitFor(() => {
      expect(vi.mocked(linkWithCredential)).toHaveBeenCalledTimes(1);
      expect(window.localStorage.getItem("pokedojo-workshop-email-for-link")).toBeNull();
      expect(result.current.pending).toBe(false);
    });
    expect(vi.mocked(signInWithEmailLink)).not.toHaveBeenCalled();
  });

  it("signs in normally when the visitor is already a linked user", async () => {
    vi.mocked(ensureUser).mockResolvedValue(makeUser(false));
    const { result } = renderHook(() => useAuth());
    await waitFor(() => {
      expect(vi.mocked(signInWithEmailLink)).toHaveBeenCalledTimes(1);
      expect(window.localStorage.getItem("pokedojo-workshop-email-for-link")).toBeNull();
      expect(result.current.pending).toBe(false);
    });
    expect(vi.mocked(linkWithCredential)).not.toHaveBeenCalled();
  });

  it("completes the link once when header and page both use auth", async () => {
    vi.mocked(ensureUser).mockResolvedValue(makeUser(true));
    // A second completion would consume the one-time link and fail, surfacing
    // the stale "Sign-in failed" error in the other consumer.
    vi.mocked(linkWithCredential)
      .mockResolvedValueOnce(Object.create(null))
      .mockRejectedValueOnce(
        new FirebaseError("auth/invalid-action-code", "credential already used"),
      );
    const { result } = renderHook(() => ({ header: useAuth(), page: useAuth() }));
    await waitFor(() => {
      expect(window.localStorage.getItem("pokedojo-workshop-email-for-link")).toBeNull();
      expect(result.current.header.pending).toBe(false);
      expect(result.current.page.pending).toBe(false);
    });
    expect(vi.mocked(linkWithCredential)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(signInWithEmailLink)).not.toHaveBeenCalled();
    expect(result.current.header.error).toBeNull();
    expect(result.current.page.error).toBeNull();
  });

  it.each([
    // What production actually returns for an email-link credential: the
    // server says EMAIL_EXISTS, which the SDK maps to email-already-in-use.
    "auth/email-already-in-use",
    "auth/credential-already-in-use",
  ])("falls back to signing in when the link is rejected with %s", async (code) => {
    // Regression: anonymous bootstrap happens on page load, so every
    // sign-in from a fresh browser tries to link first. When that email
    // already has an account the link is rejected, and without a fallback
    // the visitor is left stranded as a guest.
    vi.mocked(ensureUser).mockResolvedValue(makeUser(true));
    vi.mocked(linkWithCredential).mockRejectedValue(
      new FirebaseError(code, "already in use"),
    );
    const { result } = renderHook(() => useAuth());
    await waitFor(() => {
      expect(vi.mocked(signInWithEmailLink)).toHaveBeenCalledTimes(1);
      expect(result.current.error).toBeNull();
      expect(result.current.pending).toBe(false);
      expect(
        window.localStorage.getItem("pokedojo-workshop-email-for-link"),
      ).toBeNull();
    });
  });

  it("still surfaces unrelated sign-in failures", async () => {
    vi.mocked(ensureUser).mockResolvedValue(makeUser(true));
    vi.mocked(linkWithCredential).mockRejectedValue(
      new FirebaseError("auth/invalid-action-code", "expired link"),
    );
    const { result } = renderHook(() => useAuth());
    await waitFor(() => {
      expect(result.current.error).not.toBeNull();
    });
    expect(vi.mocked(signInWithEmailLink)).not.toHaveBeenCalled();
  });
});

describe("useAuth linkGoogle", () => {
  beforeEach(() => {
    vi.mocked(linkWithPopup).mockReset();
    vi.mocked(signInWithCredential).mockReset();
    vi.mocked(GoogleAuthProvider.credentialFromError).mockReset();
  });

  it.each([
    // A guest's anonymous account is linked to a Google identity that
    // already owns another user. Firebase reports this as
    // credential-already-in-use when the Google credential itself is
    // taken, and as email-already-in-use (server EMAIL_EXISTS) when the
    // Google account's email belongs to a different, non-anonymous user —
    // e.g. one created earlier via the email link.
    "auth/credential-already-in-use",
    "auth/email-already-in-use",
  ])("signs into the existing account when linking is rejected with %s", async (code) => {
    const anonymousUser = makeUser(true);
    mockAuth.currentUser = anonymousUser;
    const failure = new FirebaseError(code, "already in use");
    vi.mocked(linkWithPopup).mockRejectedValue(failure);
    const fakeCredential = Object.create(null);
    vi.mocked(GoogleAuthProvider.credentialFromError).mockReturnValue(fakeCredential);
    vi.mocked(signInWithCredential).mockResolvedValue(Object.create(null));

    const { result } = renderHook(() => useAuth());
    act(() => {
      result.current.linkGoogle();
    });

    await waitFor(() => {
      expect(vi.mocked(signInWithCredential)).toHaveBeenCalledWith(mockAuth, fakeCredential);
    });
    expect(result.current.error).toBeNull();
    mockAuth.currentUser = null;
  });

  it("still surfaces unrelated Google sign-in failures", async () => {
    const anonymousUser = makeUser(true);
    mockAuth.currentUser = anonymousUser;
    vi.mocked(linkWithPopup).mockRejectedValue(
      new FirebaseError("auth/popup-closed-by-user", "closed"),
    );

    const { result } = renderHook(() => useAuth());
    act(() => {
      result.current.linkGoogle();
    });

    await waitFor(() => {
      expect(result.current.error).not.toBeNull();
    });
    expect(vi.mocked(signInWithCredential)).not.toHaveBeenCalled();
    mockAuth.currentUser = null;
  });
});

describe("useAuth server session sync", () => {
  beforeEach(() => {
    vi.mocked(isSignInWithEmailLink).mockReturnValue(false);
    window.localStorage.clear();
    vi.mocked(ensureUser).mockResolvedValue(makeUser(true));
    vi.mocked(onIdTokenChanged).mockClear();
    vi.mocked(syncSessionCookie).mockReset();
    vi.mocked(clearSessionCookie).mockReset();
    vi.mocked(signOut).mockReset();
    vi.mocked(syncSessionCookie).mockReturnValue(Effect.void);
    vi.mocked(clearSessionCookie).mockReturnValue(Effect.void);
    vi.mocked(signOut).mockResolvedValue(undefined);
  });

  it("exchanges the ID token for a server session whenever it changes", async () => {
    renderHook(() => useAuth());
    const subscriber = vi.mocked(onIdTokenChanged).mock.calls[0][1];
    const user = makeUser(true);
    await act(async () => {
      if (typeof subscriber === "function") {
        subscriber(null);
        subscriber(user);
      }
    });
    expect(syncSessionCookie).toHaveBeenCalledTimes(1);
    expect(syncSessionCookie).toHaveBeenCalledWith(user);
  });

  it("clears the server session before signing out of Firebase", async () => {
    const order: string[] = [];
    vi.mocked(clearSessionCookie).mockImplementation(() =>
      Effect.sync(() => {
        order.push("clear");
      }),
    );
    vi.mocked(signOut).mockImplementation(() => {
      order.push("signOut");
      return Promise.resolve();
    });

    const { result } = renderHook(() => useAuth());
    await act(async () => {
      result.current.signOutUser();
    });
    await waitFor(() => expect(signOut).toHaveBeenCalledTimes(1));
    expect(order).toEqual(["clear", "signOut"]);
  });

  it("keeps the Firebase session when the server clear fails", async () => {
    vi.mocked(clearSessionCookie).mockImplementation(() =>
      Effect.fail(new SessionSyncError({ message: "session clear failed: HTTP 503" })),
    );
    const { result } = renderHook(() => useAuth());
    await act(async () => {
      result.current.signOutUser();
    });
    await waitFor(() => expect(result.current.error?.message).toBe("sign-out failed"));
    expect(signOut).not.toHaveBeenCalled();
  });
});
