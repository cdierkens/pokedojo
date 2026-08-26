import type { User } from "firebase/auth";

import { act, renderHook, waitFor } from "@testing-library/react";
import { FirebaseError } from "firebase/app";
import {
  GoogleAuthProvider,
  isSignInWithEmailLink,
  linkWithCredential,
  linkWithPopup,
  onAuthStateChanged,
  signInWithCredential,
  signInWithEmailLink,
} from "firebase/auth";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ensureUser } from "~/lib/firebase.client";

import { useAuth } from "./useAuth";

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

vi.mock("firebase/auth", () => ({
  EmailAuthProvider: { credentialWithLink: vi.fn() },
  GoogleAuthProvider: class MockGoogleAuthProvider {
    static credentialFromError = vi.fn(() => null);
  },
  isSignInWithEmailLink: vi.fn(() => false),
  linkWithCredential: vi.fn(),
  linkWithPopup: vi.fn(),
  onAuthStateChanged: vi.fn(() => () => undefined),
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
    vi.mocked(ensureUser).mockClear();
  });

  afterEach(() => {
    vi.mocked(isSignInWithEmailLink).mockReturnValue(false);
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
    renderHook(() => useAuth());
    await waitFor(() => {
      expect(vi.mocked(linkWithCredential)).toHaveBeenCalledTimes(1);
    });
    expect(vi.mocked(signInWithEmailLink)).not.toHaveBeenCalled();
  });

  it("signs in normally when the visitor is already a linked user", async () => {
    vi.mocked(ensureUser).mockResolvedValue(makeUser(false));
    renderHook(() => useAuth());
    await waitFor(() => {
      expect(vi.mocked(signInWithEmailLink)).toHaveBeenCalledTimes(1);
    });
    expect(vi.mocked(linkWithCredential)).not.toHaveBeenCalled();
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
    });
    expect(result.current.error).toBeNull();
    expect(
      window.localStorage.getItem("pokedojo-workshop-email-for-link"),
    ).toBeNull();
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
