import { afterEach, describe, expect, it, vi } from "vitest";

import { firestoreDatabaseId, firestoreProjectId } from "./firestore.js";

describe("Firestore target resolvers", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("defaults to the (default) database", () => {
    vi.stubEnv("FIRESTORE_DATABASE_ID", undefined);
    expect(firestoreDatabaseId()).toBe("(default)");
  });

  it("reads the database and project from the env", () => {
    vi.stubEnv("FIRESTORE_DATABASE_ID", "staging-db");
    vi.stubEnv("GOOGLE_CLOUD_PROJECT", "demo-project");
    expect(firestoreDatabaseId()).toBe("staging-db");
    expect(firestoreProjectId()).toBe("demo-project");
  });
});
