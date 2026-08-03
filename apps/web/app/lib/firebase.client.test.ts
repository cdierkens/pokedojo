import { beforeEach, describe, expect, it, vi } from "vitest";

const authState: { currentUser: null | { isAnonymous: boolean; uid: string } } = {
  currentUser: null,
};

const signInAnonymously = vi.fn(() =>
  Promise.resolve({ user: { isAnonymous: true, uid: "guest" } }),
);

vi.mock("firebase/app", () => ({
  getApps: () => [],
  initializeApp: () => ({}),
}));

vi.mock("firebase/auth", () => ({
  connectAuthEmulator: vi.fn(),
  getAuth: () => ({
    authStateReady: () => Promise.resolve(),
    get currentUser() {
      return authState.currentUser;
    },
  }),
  signInAnonymously: () => signInAnonymously(),
}));

vi.mock("firebase/firestore", () => ({
  connectFirestoreEmulator: vi.fn(),
  initializeFirestore: () => ({}),
  persistentLocalCache: vi.fn(),
  persistentMultipleTabManager: vi.fn(),
}));

describe("ensureWorkshopUser", () => {
  beforeEach(() => {
    vi.resetModules();
    authState.currentUser = null;
    signInAnonymously.mockClear();
  });

  it("creates one anonymous user and shares it across callers", async () => {
    const { ensureWorkshopUser } = await import("./firebase.client");
    // Start both before awaiting so they overlap, exercising single-flight.
    const first = ensureWorkshopUser();
    const second = ensureWorkshopUser();
    const a = await first;
    const b = await second;
    expect(signInAnonymously).toHaveBeenCalledTimes(1);
    expect(a.uid).toBe("guest");
    expect(b.uid).toBe("guest");
  });

  it("follows the signed-in user instead of a memoized guest", async () => {
    // Regression: after a guest signs in, returning the memoized anonymous
    // user kept the workspace store reading the abandoned guest workspace,
    // so the visitor's own decks looked like they had vanished.
    const { ensureWorkshopUser } = await import("./firebase.client");
    const guest = await ensureWorkshopUser();
    expect(guest.uid).toBe("guest");

    authState.currentUser = { isAnonymous: false, uid: "real-user" };
    const current = await ensureWorkshopUser();
    expect(current.uid).toBe("real-user");
  });
});
