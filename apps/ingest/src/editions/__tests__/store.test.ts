import type { Firestore } from "@google-cloud/firestore";

import { FirestoreClient } from "@pokedojo/db";
import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";

import type { EditionDocument } from "../store.js";

import { EditionStore, EditionStoreLive } from "../store.js";

describe("EditionStoreLive", () => {
  it("saves the edition using the shared db client shape", async () => {
    const writes = new Map<string, EditionDocument>();
    const mockDb = {
      collection: (collectionName: string) => ({
        doc: (id: string) => ({
          collection: (subcollectionName: string) => ({
            doc: (subId: string) => ({
              set: async (data: EditionDocument) => {
                writes.set(`${collectionName}/${id}/${subcollectionName}/${subId}`, data);
              },
            }),
          }),
          set: async (data: EditionDocument) => {
            writes.set(`${collectionName}/${id}`, data);
          },
        }),
      }),
    };
    const layer = EditionStoreLive.pipe(
      // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- minimal Firestore mock for unit tests
      Layer.provide(Layer.succeed(FirestoreClient, { db: mockDb as unknown as Firestore })),
    );
    const edition: EditionDocument = {
      generatedAt: "2026-06-02T12:00:00.000Z",
      id: "2026-06-02",
      intro: "Intro",
      itemCount: 0,
      runId: "run-1",
      sections: [],
      status: "draft",
    };

    await Effect.runPromise(
      Effect.gen(function* () {
        const store = yield* EditionStore;
        yield* store.saveEdition(edition);
      }).pipe(Effect.provide(layer)),
    );

    expect(writes.get("newsletter_editions/2026-06-02")).toEqual(edition);
    expect(writes.get("newsletter_editions/2026-06-02/runs/run-1")).toEqual(edition);
  });
});
