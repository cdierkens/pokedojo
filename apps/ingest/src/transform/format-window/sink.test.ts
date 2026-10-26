/* eslint-disable @typescript-eslint/consistent-type-assertions -- Firestore SDK mock requires type assertion */
import type { FormatWindowDoc } from "@pokedojo/types";

import { Effect } from "effect";
import { describe, expect, it, vi } from "vitest";

import { createFormatWindowSink } from "./sink.js";

const DOC: FormatWindowDoc = {
  fetchedAt: "2026-10-22T00:00:00.000Z",
  label: "TEF-30C",
  ruleset: { id: "standard", label: "Standard" },
  sourceUrl: "https://limitlesstcg.com/decks",
};

const CTX = { params: {}, pipelineName: "format-window", runId: "run-1" } as const;

function buildMockDb(setResult: Promise<void> = Promise.resolve()) {
  const set = vi.fn().mockReturnValue(setResult);
  const doc = vi.fn().mockReturnValue({ set });
  const collection = vi.fn().mockReturnValue({ doc });
  return {
    collection,
    db: { collection } as unknown as FirebaseFirestore.Firestore,
    doc,
    set,
  };
}

describe("format window sink", () => {
  it("writes nothing when the pass emitted no document", async () => {
    const { collection, db, set } = buildMockDb();
    const result = await Effect.runPromise(createFormatWindowSink(db).write([], CTX));

    expect(result).toEqual({ collection: "format_windows", documentsWritten: 0 });
    expect(collection).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
  });

  it("writes the current Standard window", async () => {
    const { collection, db, doc, set } = buildMockDb();
    const result = await Effect.runPromise(createFormatWindowSink(db).write([DOC], CTX));

    expect(result).toEqual({ collection: "format_windows", documentsWritten: 1 });
    expect(collection).toHaveBeenCalledWith("format_windows");
    expect(doc).toHaveBeenCalledWith("standard");
    expect(set).toHaveBeenCalledWith(DOC);
  });

  it("fails with SinkWriteError without clearing the previous document", async () => {
    const { db } = buildMockDb(Promise.reject(new Error("down")));
    const result = await Effect.runPromise(Effect.either(createFormatWindowSink(db).write([DOC], CTX)));

    expect(result._tag).toBe("Left");
    if (result._tag === "Left") expect(result.left._tag).toBe("SinkWriteError");
  });
});
