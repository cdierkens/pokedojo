import { signNewsletterUnsubscribeToken } from "@pokedojo/logic";
import { render, screen } from "@testing-library/react";
import { Effect, Layer } from "effect";
import { createRoutesStub, RouterContextProvider } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fakeState = vi.hoisted(() => {
  const docs: { fields: Record<string, unknown>; id: string }[] = [];
  const updates: { data: Record<string, unknown>; id: string }[] = [];
  const queries: { field: string; value: unknown }[] = [];
  let failUpdate = false;

  const scopedDb = Object.assign(Object.create(null), {
    db: Object.create(null),
    environment: "dev" as const,
    scopedCollection: (_name: string) =>
      Object.assign(Object.create(null), {
        doc: (id: string) =>
          Object.assign(Object.create(null), {
            get: () => {
              const doc = docs.find((candidate) => candidate.id === id);
              return Promise.resolve(
                doc === undefined
                  ? { data: () => undefined, exists: false, get: () => undefined }
                  : { data: () => doc.fields, exists: true, get: (field: string) => doc.fields[field] },
              );
            },
            set: (data: Record<string, unknown>) => {
              const existing = docs.find((candidate) => candidate.id === id);
              if (existing === undefined) {
                docs.push({ fields: { ...data }, id });
              } else {
                existing.fields = { ...existing.fields, ...data };
              }
              return Promise.resolve(Object.create(null));
            },
            update: (data: Record<string, unknown>) => {
              if (failUpdate) return Promise.reject(new Error("firestore write failed"));
              updates.push({ data, id });
              const existing = docs.find((candidate) => candidate.id === id);
              if (existing !== undefined) existing.fields = { ...existing.fields, ...data };
              return Promise.resolve(Object.create(null));
            },
          }),
        where: (field: string, _op: string, value: unknown) =>
          Object.assign(Object.create(null), {
            get: () => {
              queries.push({ field, value });
              return Promise.resolve({
                docs: docs
                  .filter((doc) => doc.fields[field] === value)
                  .map((doc) => ({
                    data: () => doc.fields,
                    get: (key: string) => doc.fields[key],
                    id: doc.id,
                  })),
              });
            },
          }),
      }),
  });

  return {
    docs,
    failUpdate: (value: boolean) => {
      failUpdate = value;
    },
    queries,
    reset: () => {
      docs.length = 0;
      updates.length = 0;
      queries.length = 0;
      failUpdate = false;
    },
    scopedDb,
    updates,
  };
});

vi.mock("@pokedojo/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@pokedojo/db")>();
  return {
    ...actual,
    ScopedDbLive: Layer.succeed(actual.ScopedDb, fakeState.scopedDb),
  };
});

const { action, default: NewsletterUnsubscribeRoute, loader } = await import(
  "~/routes/newsletter.unsubscribe"
);

const SECRET = "fixture-shared-unsubscribe-secret";
const EMAIL = "  Trainer@Example.COM ";

async function makeToken(email = EMAIL, secret = SECRET) {
  return Effect.runPromise(signNewsletterUnsubscribeToken(email, secret));
}

function routeArgs(request: Request) {
  return {
    context: new RouterContextProvider(),
    params: {},
    pattern: "/newsletter/unsubscribe",
    request,
    url: new URL(request.url),
  };
}

beforeEach(() => {
  fakeState.reset();
  vi.stubEnv("NEWSLETTER_UNSUBSCRIBE_SECRET", SECRET);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("newsletter unsubscribe route", () => {
  it("renders a read-only confirmation page for a valid GET token", async () => {
    fakeState.docs.push({
      fields: { email: "trainer@example.com", environment: "dev", isWaitlisted: true },
      id: "trainer@example.com",
    });
    const token = await makeToken();
    const result = await loader(
      routeArgs(new Request(`http://localhost/newsletter/unsubscribe?token=${encodeURIComponent(token)}`)),
    );

    expect(result).toEqual({ state: "confirm", token });
    expect(fakeState.queries).toHaveLength(0);
    expect(fakeState.updates).toHaveLength(0);
    expect(fakeState.docs[0]?.fields.isWaitlisted).toBe(true);
  });

  it("verifies the CLI-generated fixture token on POST and updates every matching doc", async () => {
    fakeState.docs.push(
      {
        fields: { email: "  Trainer@Example.COM  ", environment: "dev", isWaitlisted: true },
        id: "trainer@example.com",
      },
      {
        fields: { email: "TRAINER@example.com", environment: "dev", isWaitlisted: true },
        id: "Legacy-ID-123",
      },
      {
        fields: { email: " trainer@example.com", environment: "dev", isWaitlisted: true },
        id: "duplicate-doc",
      },
      {
        fields: { email: "other@example.com", environment: "dev", isWaitlisted: true },
        id: "other@example.com",
      },
      {
        fields: { email: "trainer@example.com", environment: "prod", isWaitlisted: true },
        id: "prod@example.com",
      },
    );
    const token = await makeToken();

    const result = await action(
      routeArgs(
        new Request(`http://localhost/newsletter/unsubscribe?token=${encodeURIComponent(token)}`, {
          method: "POST",
        }),
      ),
    );

    expect(result).toEqual({ state: "unsubscribed", token: "" });
    expect(fakeState.updates.map((update) => update.id).sort()).toEqual([
      "Legacy-ID-123",
      "duplicate-doc",
      "trainer@example.com",
    ]);
    for (const update of fakeState.updates) {
      expect(update.data.isWaitlisted).toBe(false);
      expect(update.data.unsubscribedAt).toBeDefined();
    }
    expect(fakeState.docs.find((doc) => doc.id === "prod@example.com")?.fields.isWaitlisted).toBe(true);
  });

  it("returns benign invalid pages for tampered, empty, or missing-secret links without writes", async () => {
    const token = await makeToken();
    const invalidRequests = [
      new Request(`http://localhost/newsletter/unsubscribe?token=${encodeURIComponent(`${token}x`)}`, {
        method: "POST",
      }),
      new Request("http://localhost/newsletter/unsubscribe", { method: "POST" }),
    ];
    for (const request of invalidRequests) {
      const result = await action(routeArgs(request));
      expect(result).toEqual({ state: "invalid", token: "" });
      expect(JSON.stringify(result)).not.toContain("trainer@example.com");
    }

    vi.stubEnv("NEWSLETTER_UNSUBSCRIBE_SECRET", "");
    const missingSecretResult = await action(
      routeArgs(
        new Request(`http://localhost/newsletter/unsubscribe?token=${encodeURIComponent(token)}`, {
          method: "POST",
        }),
      ),
    );
    expect(missingSecretResult).toEqual({ state: "invalid", token: "" });
    expect(fakeState.updates).toHaveLength(0);
  });

  it("returns benign unsubscribed state for missing, already-unsubscribed, or environment-mismatched docs", async () => {
    const token = await makeToken();
    const scenarios = [
      [],
      [
        {
          fields: { email: "trainer@example.com", environment: "dev", isWaitlisted: false },
          id: "trainer@example.com",
        },
      ],
      [
        {
          fields: { email: "trainer@example.com", environment: "prod", isWaitlisted: true },
          id: "prod@example.com",
        },
      ],
    ];

    for (const docs of scenarios) {
      fakeState.docs.length = 0;
      fakeState.docs.push(...docs);
      fakeState.updates.length = 0;
      const result = await action(
        routeArgs(
          new Request(`http://localhost/newsletter/unsubscribe?token=${encodeURIComponent(token)}`, {
            method: "POST",
          }),
        ),
      );
      expect(result).toEqual({ state: "unsubscribed", token: "" });
      expect(fakeState.updates).toHaveLength(0);
    }
  });

  it("returns a benign unavailable page on Firestore write failure", async () => {
    fakeState.docs.push({
      fields: { email: "trainer@example.com", environment: "dev", isWaitlisted: true },
      id: "trainer@example.com",
    });
    fakeState.failUpdate(true);
    const token = await makeToken();

    const result = await action(
      routeArgs(
        new Request(`http://localhost/newsletter/unsubscribe?token=${encodeURIComponent(token)}`, {
          method: "POST",
        }),
      ),
    );

    expect(result).toEqual({ state: "unavailable", token: "" });
    expect(JSON.stringify(result)).not.toContain("trainer@example.com");
  });

  it("renders a generic confirmation page and a generic invalid page", async () => {
    const ConfirmStub = createRoutesStub([
      {
        Component: NewsletterUnsubscribeRoute,
        loader: () => ({ state: "confirm", token: "fixture-token" }),
        path: "/newsletter/unsubscribe",
      },
    ]);
    render(<ConfirmStub initialEntries={["/newsletter/unsubscribe"]} />);
    expect(
      await screen.findByRole("heading", { name: /Unsubscribe from the Dojo Dispatch/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Unsubscribe$/ })).toBeInTheDocument();

    const InvalidStub = createRoutesStub([
      {
        Component: NewsletterUnsubscribeRoute,
        loader: () => ({ state: "invalid", token: "" }),
        path: "/newsletter/unsubscribe",
      },
    ]);
    render(<InvalidStub initialEntries={["/newsletter/unsubscribe"]} />);
    expect(
      await screen.findByRole("heading", { name: /This unsubscribe link is invalid/i }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/trainer@example.com/i)).toBeNull();
  });
});
