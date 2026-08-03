import type { User } from "firebase/auth";

import { act, renderHook, waitFor } from "@testing-library/react";
import { FirebaseError } from "firebase/app";
import {
  isSignInWithEmailLink,
  linkWithCredential,
  onAuthStateChanged,
  signInWithEmailLink,
} from "firebase/auth";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ensureWorkshopUser } from "~/lib/firebase.client";

import { useWorkshopAuth } from "./useWorkshopAuth";

vi.mock("~/lib/firebase.client", () => ({
  ensureWorkshopUser: vi.fn(() => Promise.resolve({ isAnonymous: true, uid: "u1" })),
  resetWorkshopUserBootstrap: vi.fn(),
  workshopAuth: { currentUser: null },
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

describe("useWorkshopAuth", () => {
  beforeEach(() => {
    vi.mocked(onAuthStateChanged).mockClear();
    vi.mocked(ensureWorkshopUser).mockClear();
  });

  afterEach(() => {
    vi.mocked(isSignInWithEmailLink).mockReturnValue(false);
    window.localStorage.clear();
  });

  it("starts in loading status", () => {
    const { result } = renderHook(() => useWorkshopAuth());
    expect(result.current.status).toBe("loading");
  });

  it("bootstraps an anonymous session once when auth state is null", async () => {
    renderHook(() => useWorkshopAuth());
    const subscriber = vi.mocked(onAuthStateChanged).mock.calls[0][1];
    await act(async () => {
      if (typeof subscriber === "function") subscriber(null);
    });
    await waitFor(() => {
      expect(vi.mocked(ensureWorkshopUser)).toHaveBeenCalledTimes(1);
    });
  });

  it("reports anonymous status for an anonymous user", async () => {
    const { result } = renderHook(() => useWorkshopAuth());
    const subscriber = vi.mocked(onAuthStateChanged).mock.calls[0][1];
    await act(async () => {
      if (typeof subscriber === "function") subscriber(makeUser(true));
    });
    expect(result.current.status).toBe("anonymous");
  });

  it("reports signed-in status for a linked user", async () => {
    const { result } = renderHook(() => useWorkshopAuth());
    const subscriber = vi.mocked(onAuthStateChanged).mock.calls[0][1];
    await act(async () => {
      if (typeof subscriber === "function") subscriber(makeUser(false));
    });
    expect(result.current.status).toBe("signed-in");
  });
});

describe("useWorkshopAuth email link completion", () => {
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
    vi.mocked(ensureWorkshopUser).mockResolvedValue(makeUser(true));
    renderHook(() => useWorkshopAuth());
    await waitFor(() => {
      expect(vi.mocked(linkWithCredential)).toHaveBeenCalledTimes(1);
    });
    expect(vi.mocked(signInWithEmailLink)).not.toHaveBeenCalled();
  });

  it("signs in normally when the visitor is already a linked user", async () => {
    vi.mocked(ensureWorkshopUser).mockResolvedValue(makeUser(false));
    renderHook(() => useWorkshopAuth());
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
    vi.mocked(ensureWorkshopUser).mockResolvedValue(makeUser(true));
    vi.mocked(linkWithCredential).mockRejectedValue(
      new FirebaseError(code, "already in use"),
    );
    const { result } = renderHook(() => useWorkshopAuth());
    await waitFor(() => {
      expect(vi.mocked(signInWithEmailLink)).toHaveBeenCalledTimes(1);
    });
    expect(result.current.error).toBeNull();
    expect(
      window.localStorage.getItem("pokedojo-workshop-email-for-link"),
    ).toBeNull();
  });

  it("still surfaces unrelated sign-in failures", async () => {
    vi.mocked(ensureWorkshopUser).mockResolvedValue(makeUser(true));
    vi.mocked(linkWithCredential).mockRejectedValue(
      new FirebaseError("auth/invalid-action-code", "expired link"),
    );
    const { result } = renderHook(() => useWorkshopAuth());
    await waitFor(() => {
      expect(result.current.error).not.toBeNull();
    });
    expect(vi.mocked(signInWithEmailLink)).not.toHaveBeenCalled();
  });
});
