// @vitest-environment node
import type { Belt, Kata, UserBeltProgress } from "@pokedojo/types";

import { Effect, Layer } from "effect";
import { RouterContextProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AUTH_COOKIE_NAME } from "~/lib/auth/identity.server";

/**
 * Dojo progress is keyed on the verified Firebase uid. Guests read default
 * progress and cannot write; a verifier outage is a 503, not an empty dojo;
 * the retired `pokedojo-session` cookie is ignored.
 */

const progressStore = new Map<string, UserBeltProgress>();

const BELT: Belt = {
  description: "First steps.",
  kataRefs: ["kata-one", "kata-two"],
  name: "White",
  order: 1,
  requiredGraduations: 2,
  slug: "white",
};

const KATAS: Kata[] = [
  { beltSlug: "white", content: {}, format: "quiz", order: 1, passingScore: 1, questionsPerAttempt: 1, slug: "kata-one", technique: "rules", title: "One" },
  { beltSlug: "white", content: {}, format: "quiz", order: 2, passingScore: 1, questionsPerAttempt: 1, slug: "kata-two", technique: "rules", title: "Two" },
];

vi.mock("@pokedojo/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@pokedojo/db")>();
  return {
    ...actual,
    DojoQueriesLive: Layer.succeed(actual.DojoQueries, {
      loadBelt: () => Effect.succeed(BELT),
      loadBelts: () => Effect.succeed([BELT]),
      loadKata: (slug: string) => {
        const kata = KATAS.find((k) => k.slug === slug);
        return kata ? Effect.succeed(kata) : Effect.fail(new actual.KataNotFoundError(slug));
      },
      loadKatasByBelt: () => Effect.succeed(KATAS),
      loadProgress: (uid: string, beltSlug: string) =>
        Effect.succeed(progressStore.get(`${uid}_${beltSlug}`) ?? null),
      saveProgress: (uid: string, beltSlug: string, progress: UserBeltProgress) =>
        Effect.sync(() => {
          progressStore.set(`${uid}_${beltSlug}`, progress);
        }),
    }),
  };
});

// The route modules transitively import the browser Firebase SDK, which needs an API key at load time.
vi.mock("~/lib/firebase.client", () => ({
  auth: {},
  ensureUser: vi.fn(),
  resetAuthBootstrap: vi.fn(),
}));

vi.mock("~/lib/auth/identity.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/lib/auth/identity.server")>();
  return {
    ...actual,
    IdentityVerifierLive: Layer.succeed(actual.IdentityVerifier, {
      createSession: () => Effect.fail(new actual.IdentityError({ message: "unused", reason: "invalid" })),
      verifySession: (cookie: string) => {
        if (cookie === "outage") {
          return Effect.fail(new actual.IdentityError({ message: "down", reason: "unavailable" }));
        }
        return cookie.startsWith("session:")
          ? Effect.succeed({ isAnonymous: true, uid: cookie.slice("session:".length) })
          : Effect.fail(new actual.IdentityError({ message: "bad", reason: "invalid" }));
      },
    }),
  };
});

const { loader: beltLoader } = await import("~/routes/dojo.$beltSlug._index");
const { action: kataAction, loader: kataLoader } = await import("~/routes/dojo.$beltSlug.$kataSlug");

const BASE = "http://localhost/dojo/white";

function actionArgs(url: string, params: Record<string, string>, headers: Record<string, string>, form: Record<string, string>) {
  const body = new URLSearchParams(form);
  return {
    context: new RouterContextProvider(),
    params,
    pattern: url,
    request: new Request(url, { body, headers: { ...headers, "content-type": "application/x-www-form-urlencoded" }, method: "POST" }),
    url: new URL(url),
  };
}

function cookieFor(uid: null | string, extra?: string): Record<string, string> {
  const parts: string[] = [];
  if (uid !== null) parts.push(`${AUTH_COOKIE_NAME}=session:${uid}`);
  if (extra) parts.push(extra);
  return parts.length ? { cookie: parts.join("; ") } : {};
}

function loaderArgs(url: string, params: Record<string, string>, headers: Record<string, string>) {
  return {
    context: new RouterContextProvider(),
    params,
    pattern: url,
    request: new Request(url, { headers }),
    url: new URL(url),
  };
}

describe("dojo progress keyed on the verified uid", () => {
  beforeEach(() => {
    progressStore.clear();
  });

  it("belt loader serves default progress and no session uid to a guest", async () => {
    const result = await beltLoader(loaderArgs(BASE, { beltSlug: "white" }, {}));
    expect(result.progress).toBeNull();
    expect(result.sessionUid).toBeNull();
    expect(result.belt.slug).toBe("white");
  });

  it("ignores the retired pokedojo-session cookie", async () => {
    const result = await beltLoader(
      loaderArgs(BASE, { beltSlug: "white" }, cookieFor(null, "pokedojo-session=legacy-device")),
    );
    expect(result.sessionUid).toBeNull();
    expect(progressStore.size).toBe(0);
  });

  it("kata action refuses to save for a guest without crashing", async () => {
    const result = await kataAction(
      actionArgs(`${BASE}/kata-one`, { beltSlug: "white", kataSlug: "kata-one" }, {}, { graduated: "true" }),
    );
    expect(result).toMatchObject({ data: { ok: false }, init: { status: 401 } });
    expect(progressStore.size).toBe(0);
  });

  it("kata action saves under the verified uid and the loader reads it back", async () => {
    const saved = await kataAction(
      actionArgs(`${BASE}/kata-one`, { beltSlug: "white", kataSlug: "kata-one" }, cookieFor("uid-a"), { graduated: "true" }),
    );
    expect(saved).toMatchObject({ nextKataSlug: "kata-two", ok: true });
    expect(progressStore.get("uid-a_white")?.graduatedKatas).toEqual(["kata-one"]);

    const belt = await beltLoader(loaderArgs(BASE, { beltSlug: "white" }, cookieFor("uid-a")));
    expect(belt.sessionUid).toBe("uid-a");
    expect(belt.progress?.graduatedKatas).toEqual(["kata-one"]);

    const other = await beltLoader(loaderArgs(BASE, { beltSlug: "white" }, cookieFor("uid-b")));
    expect(other.progress).toBeNull();
  });

  it("kata loader locks later katas for a guest but unlocks them for the graduated uid", async () => {
    progressStore.set("uid-a_white", {
      beltEarned: false,
      graduatedKatas: ["kata-one"],
      gymLeaderAttempts: 0,
      gymLeaderPassed: false,
      highestUnlocked: 2,
    });

    const unlocked = await kataLoader(
      loaderArgs(`${BASE}/kata-two`, { beltSlug: "white", kataSlug: "kata-two" }, cookieFor("uid-a")),
    );
    expect(unlocked.kata.slug).toBe("kata-two");

    await expect(
      kataLoader(loaderArgs(`${BASE}/kata-two`, { beltSlug: "white", kataSlug: "kata-two" }, {})),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("a verifier outage is a 503, not an empty dojo", async () => {
    await expect(
      beltLoader(loaderArgs(BASE, { beltSlug: "white" }, { cookie: `${AUTH_COOKIE_NAME}=outage` })),
    ).rejects.toMatchObject({ status: 503 });
  });
});
