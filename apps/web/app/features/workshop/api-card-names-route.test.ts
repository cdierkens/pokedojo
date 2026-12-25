// @vitest-environment node
import { Layer } from "effect";
import { RouterContextProvider } from "react-router";
import { describe, expect, it, vi } from "vitest";

const poolGetMock = vi.hoisted(() => vi.fn());
const flags = vi.hoisted(() => ({ enabled: true, unavailable: false }));

vi.mock("@pokedojo/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@pokedojo/db")>();
  const { Effect } = await import("effect");
  return {
    ...actual,
    StandardCardPoolLive: Layer.succeed(actual.StandardCardPool, {
      get: (options: unknown) =>
        flags.unavailable
          ? Effect.fail(new actual.FirestoreConnectionError("listStandard", new Error("down")))
          : Effect.sync(() => poolGetMock(options)),
    }),
  };
});

vi.mock("~/lib/feature-flags.server", () => ({
  isEnabled: async () => flags.enabled,
}));

vi.mock("~/lib/firebase.client", () => ({
  auth: {},
  ensureUser: vi.fn(),
  resetAuthBootstrap: vi.fn(),
}));

const { loader } = await import("~/routes/api.card-names");

const call = () =>
  loader({
    context: new RouterContextProvider(),
    params: {},
    pattern: "/api/card-names",
    request: new Request("http://localhost/api/card-names"),
    url: new URL("http://localhost/api/card-names"),
  });

const bodyOf = async (promise: ReturnType<typeof call>) => {
  const response = await promise;
  return response.data;
};

const responseOf = async (promise: ReturnType<typeof call>) => {
  const response = await promise;
  return new Response(JSON.stringify(response.data), response.init ?? undefined);
};

describe("/api/card-names loader", () => {
  it("returns a disabled envelope without querying the pool when the flag is off", async () => {
    flags.enabled = false;
    poolGetMock.mockClear();
    expect(await bodyOf(call())).toEqual({
      error: { code: "disabled", message: "Card search is unavailable." },
      ok: false,
    });
    expect(poolGetMock).not.toHaveBeenCalled();
    const response = await responseOf(call());
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("returns a compact sorted deduped names-only payload from the cached Standard pool", async () => {
    flags.enabled = true;
    poolGetMock.mockClear();
    poolGetMock.mockReturnValue({
      byId: new Map(),
      cards: [
        { name: "Ultra Ball" },
        { name: "Grass Energy" },
        { name: "Ultra Ball" },
        { name: "Professor's Research" },
      ],
    });
    const body = await bodyOf(call());
    expect(poolGetMock).toHaveBeenCalledWith({ includeBasicEnergy: true, ruleset: "standard" });
    expect(body).toEqual({
      names: ["Grass Energy", "Professor's Research", "Ultra Ball"],
      ok: true,
    });
    expect(Object.keys(body).sort()).toEqual(["names", "ok"]);
    if (!("names" in body)) expect.unreachable("expected names payload");
    expect(body.names.every((name: unknown) => typeof name === "string")).toBe(true);
    expect(Buffer.byteLength(JSON.stringify(body))).toBeLessThan(200);
    const response = await responseOf(call());
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("maps a pool failure to an unavailable envelope", async () => {
    flags.enabled = true;
    flags.unavailable = true;
    const body = await bodyOf(call());
    flags.unavailable = false;
    expect(body).toMatchObject({ error: { code: "unavailable" }, ok: false });
  });
});
