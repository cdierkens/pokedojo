import { Layer } from "effect";
import { RouterContextProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

const fakeState = vi.hoisted(() => {
  const docs = new Map<string, Record<string, unknown>>();
  const setCalls: { data: Record<string, unknown>; id: string; options: unknown }[] = [];
  let failWrite = false;

  const scopedDb = Object.assign(Object.create(null), {
    db: Object.create(null),
    environment: "dev" as const,
    scopedCollection: (_name: string) =>
      Object.assign(Object.create(null), {
        doc: (id: string) =>
          Object.assign(Object.create(null), {
            get: () => {
              const doc = docs.get(id);
              return Promise.resolve({
                exists: doc !== undefined,
                get: (field: string) => doc?.[field],
              });
            },
            set: (data: Record<string, unknown>, options: unknown) => {
              if (failWrite) return Promise.reject(new Error("firestore write failed"));
              setCalls.push({ data, id, options });
              docs.set(id, { ...docs.get(id), ...data });
              return Promise.resolve(Object.create(null));
            },
            update: (data: Record<string, unknown>) => {
              docs.set(id, { ...docs.get(id), ...data });
              return Promise.resolve(Object.create(null));
            },
          }),
      }),
  });

  return {
    docs,
    failWrite: (value: boolean) => {
      failWrite = value;
    },
    reset: () => {
      docs.clear();
      setCalls.length = 0;
      failWrite = false;
    },
    scopedDb,
    setCalls,
  };
});

vi.mock("@pokedojo/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@pokedojo/db")>();
  return {
    ...actual,
    ScopedDbLive: Layer.succeed(actual.ScopedDb, fakeState.scopedDb),
  };
});

const { newsletterSignupAction: action } = await import("./newsletter-signup-action.server");
const { action: homeAction } = await import("~/routes/_index");

function post(email: string) {
  const body = new FormData();
  body.set("email", email);
  return new Request("http://localhost/", { body, method: "POST" });
}

function routeArgs(request: Request) {
  return {
    context: new RouterContextProvider(),
    params: {},
    pattern: "/",
    request,
    url: new URL(request.url),
  };
}

beforeEach(() => {
  fakeState.reset();
});

describe("newsletter signup action", () => {
  it("wires the home route action to the shared signup action", () => {
    expect(homeAction).toBe(action);
  });

  it("writes a trim/lowercase-normalized email to the Firestore waitlist collection", async () => {
    const result = await action(routeArgs(post("  Trainer@Example.COM  ")));

    expect(result).toEqual({ email: "trainer@example.com", status: "success" });
    expect(fakeState.setCalls).toHaveLength(1);
    expect(fakeState.setCalls[0]?.id).toBe("trainer@example.com");
    expect(fakeState.setCalls[0]?.data).toMatchObject({
      email: "trainer@example.com",
      isWaitlisted: true,
    });
    expect(fakeState.setCalls[0]?.options).toEqual({ merge: true });
  });

  it("returns an explicit validation error for an invalid email without writing", async () => {
    const result = await action(routeArgs(post("not-an-email")));

    expect(result).toEqual({ error: "Enter a valid email address.", status: "invalid" });
    expect(fakeState.setCalls).toHaveLength(0);
  });

  it("returns an explicit validation error for an empty email without writing", async () => {
    const result = await action(routeArgs(post("   ")));

    expect(result).toEqual({ error: "Enter your email address.", status: "invalid" });
    expect(fakeState.setCalls).toHaveLength(0);
  });

  it.each(["a/b@example.com", "a/b/c@d.com"])(
    "rejects slash-bearing email %s without writing",
    async (email) => {
      const result = await action(routeArgs(post(email)));

      expect(result).toEqual({ error: "Enter a valid email address.", status: "invalid" });
      expect(fakeState.setCalls).toHaveLength(0);
    },
  );

  it("returns a storage error without false success when the Firestore write fails", async () => {
    fakeState.failWrite(true);

    const result = await action(routeArgs(post("trainer@example.com")));

    expect(result).toEqual({
      error: "We couldn't subscribe you right now. Please try again in a moment.",
      status: "error",
    });
    expect(fakeState.setCalls).toHaveLength(0);
  });
});
