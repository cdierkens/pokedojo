import { Firestore } from "@google-cloud/firestore";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import type { ScopedDb } from "./scoped-db.js";

import { addToWaitlist, listWaitlistEmails, Timestamp, unsubscribeFromWaitlist } from "./firestore.js";

interface FakeDoc {
  fields: Record<string, unknown>;
  id: string;
}

interface FakeOptions {
  failUpdate?: boolean;
  filterEnvironment?: boolean;
}

function makeFakeScopedDb(initial: readonly FakeDoc[], options: FakeOptions = {}) {
  const docs = initial.map((doc) => ({ fields: { ...doc.fields }, id: doc.id }));
  const updates: { data: Record<string, unknown>; id: string }[] = [];
  const setCalls: { data: Record<string, unknown>; id: string }[] = [];

  const scopedDb: ScopedDb = Object.assign(Object.create(null), {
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
              setCalls.push({ data, id });
              const existing = docs.find((candidate) => candidate.id === id);
              if (existing === undefined) {
                docs.push({ fields: { ...data }, id });
              } else {
                existing.fields = { ...existing.fields, ...data };
              }
              return Promise.resolve(Object.create(null));
            },
            update: (data: Record<string, unknown>) => {
              if (options.failUpdate === true) {
                return Promise.reject(new Error("firestore write failed"));
              }
              updates.push({ data, id });
              const existing = docs.find((candidate) => candidate.id === id);
              if (existing !== undefined) {
                existing.fields = { ...existing.fields, ...data };
              }
              return Promise.resolve(Object.create(null));
            },
          }),
        where: (field: string, _op: string, value: unknown) =>
          Object.assign(Object.create(null), {
            get: () =>
              Promise.resolve({
                docs: docs
                  .filter(
                    (doc) =>
                      doc.fields[field] === value &&
                      (options.filterEnvironment !== true ||
                        doc.fields.environment === scopedDb.environment),
                  )
                  .map((doc) => ({
                    data: () => doc.fields,
                    get: (key: string) => doc.fields[key],
                    id: doc.id,
                  })),
              }),
          }),
      }),
  });

  return { docs, scopedDb, setCalls, updates };
}

describe("newsletter waitlist persistence", () => {
  it("normalizes whitespace and case in addToWaitlist", async () => {
    const fake = makeFakeScopedDb([]);
    const result = await Effect.runPromise(addToWaitlist(fake.scopedDb, "  Trainer@Example.COM  "));

    expect(result.email).toBe("trainer@example.com");
    expect(fake.setCalls[0]?.id).toBe("trainer@example.com");
    expect(fake.setCalls[0]?.data.email).toBe("trainer@example.com");
    expect(fake.setCalls[0]?.data.isWaitlisted).toBe(true);
  });

  it("maps a synchronous waitlist document path error to an Effect failure", async () => {
    const firestore = new Firestore({ projectId: "test" });
    const scopedDb: ScopedDb = {
      db: firestore,
      environment: "dev",
      scopedCollection: (name) => {
        const base = firestore.collection(name);
        return {
          doc: (id) => base.doc(id),
          where: (fieldPath, opStr, value) => base.where(fieldPath, opStr, value),
        };
      },
    };

    const exit = await Effect.runPromiseExit(addToWaitlist(scopedDb, "a/b@example.com"));

    expect(exit._tag).toBe("Failure");
    if (exit._tag !== "Failure") return;
    expect(exit.cause._tag).toBe("Fail");
    if (exit.cause._tag !== "Fail") return;
    expect(exit.cause.error).toBeInstanceOf(Error);
    expect(String(exit.cause.error)).toContain("Failed to add to waitlist");
  });

  it("clears unsubscribedAt when a subscriber reactivates", async () => {
    const fake = makeFakeScopedDb([
      {
        fields: { email: "trainer@example.com", environment: "dev", isWaitlisted: true },
        id: "trainer@example.com",
      },
    ]);

    await Effect.runPromise(unsubscribeFromWaitlist(fake.scopedDb, "trainer@example.com"));
    expect(fake.docs[0]?.fields.isWaitlisted).toBe(false);
    expect(fake.docs[0]?.fields.unsubscribedAt).toBeInstanceOf(Timestamp);

    await Effect.runPromise(addToWaitlist(fake.scopedDb, "Trainer@Example.com"));

    expect(fake.docs[0]?.fields.isWaitlisted).toBe(true);
    expect(fake.docs[0]?.fields.unsubscribedAt).toBeNull();
    await expect(Effect.runPromise(listWaitlistEmails(fake.scopedDb))).resolves.toEqual([
      "trainer@example.com",
    ]);
  });

  it("normalizes stored addresses in listWaitlistEmails", async () => {
    const fake = makeFakeScopedDb([
      {
        fields: { email: "  Mixed@Example.COM ", environment: "dev", isWaitlisted: true },
        id: "mixed",
      },
    ]);

    await expect(Effect.runPromise(listWaitlistEmails(fake.scopedDb))).resolves.toEqual([
      "mixed@example.com",
    ]);
  });

  it("unsubscribes every matching normalized, legacy, and duplicate doc and excludes them from sends", async () => {
    const fake = makeFakeScopedDb(
      [
        {
          fields: {
            email: "  Trainer@Example.COM  ",
            environment: "dev",
            isWaitlisted: true,
          },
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
      ],
      { filterEnvironment: false },
    );

    const result = await Effect.runPromise(
      unsubscribeFromWaitlist(fake.scopedDb, "  TRAINER@Example.COM "),
    );

    expect(result.updated).toBe(3);
    expect(fake.updates.map((update) => update.id).sort()).toEqual([
      "Legacy-ID-123",
      "duplicate-doc",
      "trainer@example.com",
    ]);
    for (const update of fake.updates) {
      expect(update.data.isWaitlisted).toBe(false);
      expect(update.data.unsubscribedAt).toBeInstanceOf(Timestamp);
    }

    const scopedFake = makeFakeScopedDb(fake.docs, { filterEnvironment: true });
    const active = await Effect.runPromise(listWaitlistEmails(scopedFake.scopedDb));
    expect(active).toEqual(["other@example.com"]);
    expect(fake.docs.find((doc) => doc.id === "prod@example.com")?.fields.isWaitlisted).toBe(true);
  });

  it("returns a benign zero-update result for missing or non-matching addresses", async () => {
    const fake = makeFakeScopedDb([
      {
        fields: { email: "other@example.com", environment: "dev", isWaitlisted: true },
        id: "other@example.com",
      },
    ]);

    const result = await Effect.runPromise(
      unsubscribeFromWaitlist(fake.scopedDb, "missing@example.com"),
    );

    expect(result.updated).toBe(0);
    expect(fake.updates).toEqual([]);
  });

  it("maps Firestore write failures to UnsubscribeWaitlistError", async () => {
    const fake = makeFakeScopedDb(
      [
        {
          fields: { email: "trainer@example.com", environment: "dev", isWaitlisted: true },
          id: "trainer@example.com",
        },
      ],
      { failUpdate: true },
    );

    const exit = await Effect.runPromiseExit(
      unsubscribeFromWaitlist(fake.scopedDb, "trainer@example.com"),
    );

    expect(exit._tag).toBe("Failure");
    if (exit._tag !== "Failure") return;
    expect(exit.cause._tag).toBe("Fail");
    if (exit.cause._tag !== "Fail") return;
    expect(exit.cause.error._tag).toBe("UnsubscribeWaitlistError");
  });
});
