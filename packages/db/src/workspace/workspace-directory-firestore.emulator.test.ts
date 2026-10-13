/**
 * Integration test: the Firestore WorkspaceDirectory lists workspaces that
 * hold only subcollections (no workspace doc).
 *
 * Requires FIRESTORE_EMULATOR_HOST. Run via `pnpm test:integration`.
 */
import { Effect } from "effect";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";

import { getDb } from "../firestore.js";
import { makeFirestoreWorkspaceDirectory } from "./workspace-directory-firestore.js";

const hasEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const describeEmulator = hasEmulator ? describe : describe.skip;

describeEmulator("Firestore WorkspaceDirectory (emulator)", () => {
  it("lists workspaces with and without a workspace doc", async () => {
    const db = getDb();
    const suffix = randomUUID().slice(0, 8);
    const bare = `dir-bare-${suffix}`;
    const withDoc = `dir-doc-${suffix}`;
    await db.collection("workspaces").doc(bare).collection("games").doc("g1").set({ id: "g1" });
    await db.collection("workspaces").doc(withDoc).set({ createdAt: 1 });
    const uids = await Effect.runPromise(makeFirestoreWorkspaceDirectory(db).listUids);
    expect(uids).toEqual(expect.arrayContaining([bare, withDoc]));
  });
});
