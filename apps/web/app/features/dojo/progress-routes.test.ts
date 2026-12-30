import type { UserProgressDoc } from "@pokedojo/db";
// @vitest-environment node
import type { Belt, Kata, UserBeltProgress } from "@pokedojo/types";

import { Effect, Layer } from "effect";
import { RouterContextProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AUTH_COOKIE_NAME } from "~/lib/auth/identity.server";
import { MAX_FORM_BODY_BYTES, MAX_SNAPSHOT_BYTES } from "~/lib/request-body";

/**
 * Dojo progress is keyed on the verified Firebase uid. Guests read default
 * progress and cannot write; a verifier outage is a 503, not an empty dojo;
 * the retired `pokedojo-session` cookie is ignored.
 */

const progressStore = new Map<string, UserBeltProgress>();
const scenarioProgressStore = new Map<string, UserProgressDoc>();

const BELT: Belt = {
  description: "First steps.",
  gymLeaderSlug: "white-gym-leader",
  kataRefs: ["kata-one", "kata-two"],
  name: "White",
  order: 1,
  requiredGraduations: 2,
  slug: "white",
};

const GYM_LEADER: Kata = {
  beltSlug: "white",
  content: { parts: [], passingScore: 1, title: "White Gym Leader" },
  format: "quiz",
  order: 99,
  passingScore: 1,
  questionsPerAttempt: 1,
  slug: "white-gym-leader",
  technique: "rules",
  title: "Gym Leader",
};

const SCENARIO = {
  _id: "opening-hand",
  description: "Read the opening hand.",
  gymSlug: "card-chain",
  slug: "opening-hand",
  steps: [],
  title: "Opening Hand",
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
        const kata = [...KATAS, GYM_LEADER].find((k) => k.slug === slug);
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
    ScenarioQueriesLive: Layer.succeed(actual.ScenarioQueries, {
      loadByGym: () => Effect.succeed([]),
      loadBySlug: () => Effect.succeed(SCENARIO),
      loadProgress: (uid: string, slug: string) =>
        Effect.succeed(scenarioProgressStore.get(`${uid}_${slug}`) ?? null),
      loadRawBySlug: () => Effect.succeed(SCENARIO),
      saveProgress: (uid: string, slug: string, snapshot: unknown) =>
        Effect.sync(() => {
          scenarioProgressStore.set(`${uid}_${slug}`, { completed: false, completedAt: null, scenarioSlug: slug, sessionId: uid, snapshot });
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
          ? Effect.succeed({ email: null, isAnonymous: true, uid: cookie.slice("session:".length) })
          : Effect.fail(new actual.IdentityError({ message: "bad", reason: "invalid" }));
      },
    }),
  };
});

const { loader: beltLoader } = await import("~/routes/dojo.$beltSlug._index");
const { action: kataAction, loader: kataLoader } = await import("~/routes/dojo.$beltSlug.$kataSlug");
const { loader: indexLoader } = await import("~/routes/dojo._index");
const { action: gymLeaderAction, loader: gymLeaderLoader } = await import("~/routes/dojo.$beltSlug.gym-leader");
const { action: scenarioAction, loader: scenarioLoader } = await import("~/routes/gyms.$gymSlug.$scenarioSlug");

const GRADUATED: UserBeltProgress = {
  beltEarned: false,
  graduatedKatas: ["kata-one", "kata-two"],
  gymLeaderAttempts: 0,
  gymLeaderPassed: false,
  highestUnlocked: 2,
};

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

function chunkedActionArgs(
  url: string,
  params: Record<string, string>,
  headers: Record<string, string>,
  chunks: readonly string[],
) {
  const body = new Blob([...chunks]);
  return {
    context: new RouterContextProvider(),
    params,
    pattern: url,
    request: new Request(url, {
      body,
      headers: { ...headers, "content-type": "application/x-www-form-urlencoded" },
      method: "POST",
    }),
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
    scenarioProgressStore.clear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("rejects flagged-off dojo loaders and actions with 404 and no writes", async () => {
    vi.stubEnv("POKEDOJO_ENV", "production");
    vi.stubEnv("NODE_ENV", "production");
    const url = "https://pokedojo.pro/dojo/white";
    const kataParams = { beltSlug: "white", kataSlug: "kata-one" };
    const gymLeaderParams = { beltSlug: "white" };

    await expect(
      kataLoader(loaderArgs(`${url}/kata-one`, kataParams, cookieFor("uid-a"))),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      kataAction(actionArgs(`${url}/kata-one`, kataParams, cookieFor("uid-a"), { graduated: "true" })),
    ).rejects.toMatchObject({ status: 404 });

    await expect(
      gymLeaderLoader(loaderArgs(`${url}/gym-leader`, gymLeaderParams, cookieFor("uid-a"))),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      gymLeaderAction(actionArgs(`${url}/gym-leader`, gymLeaderParams, cookieFor("uid-a"), { passed: "true" })),
    ).rejects.toMatchObject({ status: 404 });

    expect(progressStore.size).toBe(0);
  });

  it("rejects a flagged-off gyms scenario loader and action with 404 and no writes", async () => {
    vi.stubEnv("POKEDOJO_ENV", "production");
    vi.stubEnv("NODE_ENV", "production");
    const url = "https://pokedojo.pro/gyms/card-chain/opening-hand";
    const params = { gymSlug: "card-chain", scenarioSlug: "opening-hand" };

    await expect(
      scenarioLoader(loaderArgs(url, params, cookieFor("uid-a"))),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      scenarioAction(actionArgs(url, params, cookieFor("uid-a"), { snapshot: JSON.stringify({ step: 1 }) })),
    ).rejects.toMatchObject({ status: 404 });

    expect(scenarioProgressStore.size).toBe(0);
  });

  it("index loader returns per-belt progress for the uid and none for a guest", async () => {
    progressStore.set("uid-a_white", GRADUATED);
    const guest = await indexLoader(loaderArgs("http://localhost/dojo", {}, {}));
    expect(guest.sessionUid).toBeNull();
    expect(guest.beltData[0]?.progress).toBeNull();

    const known = await indexLoader(loaderArgs("http://localhost/dojo", {}, cookieFor("uid-a")));
    expect(known.sessionUid).toBe("uid-a");
    expect(known.beltData[0]?.progress?.graduatedKatas).toEqual(["kata-one", "kata-two"]);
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

  it("kata action degrades to an inline 503 when the verifier is down", async () => {
    const result = await kataAction(
      actionArgs(`${BASE}/kata-one`, { beltSlug: "white", kataSlug: "kata-one" }, { cookie: `${AUTH_COOKIE_NAME}=outage` }, { graduated: "true" }),
    );
    expect(result).toMatchObject({ data: { ok: false }, init: { status: 503 } });
    expect(progressStore.size).toBe(0);
  });

  it("gym leader is locked for a guest and open for the graduated uid", async () => {
    progressStore.set("uid-a_white", GRADUATED);
    await expect(
      gymLeaderLoader(loaderArgs(`${BASE}/gym-leader`, { beltSlug: "white" }, {})),
    ).rejects.toMatchObject({ status: 403 });

    const open = await gymLeaderLoader(loaderArgs(`${BASE}/gym-leader`, { beltSlug: "white" }, cookieFor("uid-a")));
    expect(open.sessionUid).toBe("uid-a");
    expect(open.content.title).toBe("White Gym Leader");
  });

  it("gym leader action refuses a guest and records a pass for the uid", async () => {
    const guest = await gymLeaderAction(
      actionArgs(`${BASE}/gym-leader`, { beltSlug: "white" }, {}, { passed: "true" }),
    );
    expect(guest).toMatchObject({ data: { ok: false }, init: { status: 401 } });

    progressStore.set("uid-a_white", GRADUATED);
    const passed = await gymLeaderAction(
      actionArgs(`${BASE}/gym-leader`, { beltSlug: "white" }, cookieFor("uid-a"), { passed: "true" }),
    );
    expect(passed).toMatchObject({ beltEarned: true, ok: true });
    expect(progressStore.get("uid-a_white")?.gymLeaderPassed).toBe(true);
  });

  it("gym scenario loads for a guest with no snapshot and saves snapshots under the uid", async () => {
    const url = "http://localhost/gyms/card-chain/opening-hand";
    const params = { gymSlug: "card-chain", scenarioSlug: "opening-hand" };
    const snapshot = { context: {}, value: "presenting" };

    const guest = await scenarioLoader(loaderArgs(url, params, {}));
    expect(guest.sessionUid).toBeNull();
    expect(guest.savedSnapshot).toBeNull();

    const refused = await scenarioAction(actionArgs(url, params, {}, { snapshot: JSON.stringify(snapshot) }));
    expect(refused).toMatchObject({ data: { ok: false }, init: { status: 401 } });
    expect(scenarioProgressStore.size).toBe(0);

    const saved = await scenarioAction(actionArgs(url, params, cookieFor("uid-a"), { snapshot: JSON.stringify(snapshot) }));
    expect(saved).toMatchObject({ ok: true });

    const known = await scenarioLoader(loaderArgs(url, params, cookieFor("uid-a")));
    expect(known.sessionUid).toBe("uid-a");
    expect(known.savedSnapshot).toEqual(snapshot);
  });

  it("gym scenario rejects malformed, schema-invalid, oversized, and chunked oversized snapshots", async () => {
    const url = "http://localhost/gyms/card-chain/opening-hand";
    const params = { gymSlug: "card-chain", scenarioSlug: "opening-hand" };
    const headers = cookieFor("uid-a");

    await expect(
      scenarioAction(actionArgs(url, params, headers, { snapshot: "{" })),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      scenarioAction(actionArgs(url, params, headers, { snapshot: JSON.stringify({ context: [], value: "presenting" }) })),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      scenarioAction(actionArgs(url, params, headers, { snapshot: JSON.stringify({ context: {}, value: "x".repeat(MAX_SNAPSHOT_BYTES) }) })),
    ).rejects.toMatchObject({ status: 413 });
    await expect(
      scenarioAction(
        chunkedActionArgs(url, params, headers, [
          "snapshot=",
          "x".repeat(MAX_FORM_BODY_BYTES),
        ]),
      ),
    ).rejects.toMatchObject({ status: 413 });
    expect(scenarioProgressStore.size).toBe(0);
  });

  it("gym scenario still renders when the verifier is down", async () => {
    const url = "http://localhost/gyms/card-chain/opening-hand";
    const result = await scenarioLoader(
      loaderArgs(url, { gymSlug: "card-chain", scenarioSlug: "opening-hand" }, { cookie: `${AUTH_COOKIE_NAME}=outage` }),
    );
    expect(result.sessionUid).toBeNull();
    expect(result.savedSnapshot).toBeNull();
  });

  it("a verifier outage is a 503, not an empty dojo", async () => {
    await expect(
      beltLoader(loaderArgs(BASE, { beltSlug: "white" }, { cookie: `${AUTH_COOKIE_NAME}=outage` })),
    ).rejects.toMatchObject({ status: 503 });
  });
});
