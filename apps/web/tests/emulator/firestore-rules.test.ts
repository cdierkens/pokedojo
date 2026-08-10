import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, it } from "vitest";

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    firestore: {
      rules: readFileSync(
        new URL("../../../../firestore.rules", import.meta.url),
        "utf8",
      ),
    },
    projectId: "demo-pokedojo",
  });
  await env.clearFirestore();
});

afterAll(async () => {
  await env.cleanup();
});

describe("firestore security rules", () => {
  it("allows a user to write and read their own workspace", async () => {
    const db = env.authenticatedContext("alice").firestore();
    await assertSucceeds(
      db.doc("workspaces/alice/decks/d1").set({ name: "Slowking" }),
    );
    await assertSucceeds(db.doc("workspaces/alice/decks/d1").get());
  });

  it("denies reading or writing another user's workspace", async () => {
    const db = env.authenticatedContext("bob").firestore();
    await assertFails(db.doc("workspaces/alice/decks/d1").get());
    await assertFails(db.doc("workspaces/alice/decks/d1").set({ name: "x" }));
  });

  it("denies unauthenticated access to workspaces", async () => {
    const db = env.unauthenticatedContext().firestore();
    await assertFails(db.doc("workspaces/alice/decks/d1").get());
  });

  it("denies client access to pipeline collections", async () => {
    const db = env.authenticatedContext("alice").firestore();
    await assertFails(db.doc("cards/sv03-006").get());
    await assertFails(db.doc("cards/sv03-006").set({ name: "hack" }));
    await assertFails(db.doc("scenarios/s1").get());
  });
});
