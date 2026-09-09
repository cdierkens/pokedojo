import { Effect, Logger, LogLevel, Schema } from "effect";
import { describe, expect, it } from "vitest";

import { decodeFirestoreDoc, decodeFirestoreDocOrFail, decodeFirestoreDocs, FirestoreDecodeError } from "./decode.js";

const PersonSchema = Schema.Struct({
  name: Schema.String,
});

/** Runs an Effect, capturing every log message emitted at WARN or above. */
async function runCapturingWarnings<A>(effect: Effect.Effect<A>): Promise<{ readonly logs: readonly string[]; readonly value: A }> {
  const logs: string[] = [];
  const captureLogger = Logger.make(({ logLevel, message }) => {
    if (logLevel._tag === "Warning" || logLevel._tag === "Error") {
      logs.push(String(message));
    }
  });
  const value = await Effect.runPromise(
    effect.pipe(
      Logger.withMinimumLogLevel(LogLevel.Warning),
      Effect.provide(Logger.replace(Logger.defaultLogger, captureLogger)),
    ),
  );
  return { logs, value };
}

describe("decodeFirestoreDoc", () => {
  it("succeeds with the decoded value for a well-formed document", async () => {
    const { logs, value } = await runCapturingWarnings(
      decodeFirestoreDoc(PersonSchema)({
        collection: "people",
        docId: "1",
        operation: "people.get",
        raw: { name: "Ash" },
      }),
    );
    expect(value).toEqual({ name: "Ash" });
    expect(logs).toEqual([]);
  });

  it("drops an undecodable document, logging a warning naming the collection/docId/operation instead of failing", async () => {
    const { logs, value } = await runCapturingWarnings(
      decodeFirestoreDoc(PersonSchema)({
        collection: "people",
        docId: "2",
        operation: "people.get",
        raw: { name: 42 },
      }),
    );
    expect(value).toBeNull();
    expect(logs).toHaveLength(1);
    expect(logs[0]).toContain("people");
    expect(logs[0]).toContain("2");
    expect(logs[0]).toContain("people.get");
  });
});

describe("decodeFirestoreDocs", () => {
  it("decodes every well-formed document and drops the rest", async () => {
    const { value } = await runCapturingWarnings(
      decodeFirestoreDocs(PersonSchema)({
        collection: "people",
        docs: [
          { data: { name: "Ash" }, id: "1" },
          { data: { name: 42 }, id: "2" },
          { data: { name: "Misty" }, id: "3" },
        ],
        operation: "people.list",
      }),
    );
    expect(value).toEqual([{ name: "Ash" }, { name: "Misty" }]);
  });

  it("returns an empty array when every document is undecodable", async () => {
    const { value } = await runCapturingWarnings(
      decodeFirestoreDocs(PersonSchema)({
        collection: "people",
        docs: [{ data: { name: 1 }, id: "1" }],
        operation: "people.list",
      }),
    );
    expect(value).toEqual([]);
  });
});

describe("decodeFirestoreDocOrFail", () => {
  it("succeeds with the decoded value for a well-formed document", async () => {
    const result = await Effect.runPromise(
      decodeFirestoreDocOrFail(PersonSchema)({
        collection: "people",
        docId: "1",
        operation: "people.getById",
        raw: { name: "Ash" },
      }),
    );
    expect(result).toEqual({ name: "Ash" });
  });

  it("fails with a typed FirestoreDecodeError for an undecodable document", async () => {
    const exit = await Effect.runPromiseExit(
      decodeFirestoreDocOrFail(PersonSchema)({
        collection: "people",
        docId: "2",
        operation: "people.getById",
        raw: { name: 42 },
      }),
    );

    expect(exit._tag).toBe("Failure");
    if (exit._tag !== "Failure") return;
    expect(exit.cause._tag).toBe("Fail");
    if (exit.cause._tag !== "Fail") return;
    expect(exit.cause.error).toBeInstanceOf(FirestoreDecodeError);
    expect(exit.cause.error).toMatchObject({ collection: "people", docId: "2", operation: "people.getById" });
  });
});
