/* eslint-disable @typescript-eslint/consistent-type-assertions -- Firestore SDK mock requires type assertion */
import type { FormatWindowDoc } from "@pokedojo/types";

import { Effect, Logger, LogLevel, Option } from "effect";
import { describe, expect, it, vi } from "vitest";

import { makeFormatWindowQueries } from "./format-windows-firestore.js";

const DOC: FormatWindowDoc = {
  fetchedAt: "2026-10-22T00:00:00.000Z",
  label: "TEF-30C",
  ruleset: { id: "standard", label: "Standard" },
  sourceUrl: "https://limitlesstcg.com/decks",
};

function buildMockDb(getResult: unknown) {
  const get = vi.fn().mockResolvedValue(getResult);
  const doc = vi.fn().mockReturnValue({ get });
  const collection = vi.fn().mockReturnValue({ doc });
  return {
    collection,
    db: { collection } as unknown as FirebaseFirestore.Firestore,
    doc,
    get,
  };
}

const captureWarnings = <A, E>(effect: Effect.Effect<A, E>) => {
  const logs: string[] = [];
  const logger = Logger.make(({ logLevel, message }) => {
    if (logLevel._tag === "Warning") logs.push(String(message));
  });
  return Effect.runPromise(
    effect.pipe(
      Logger.withMinimumLogLevel(LogLevel.Warning),
      Effect.provide(Logger.replace(Logger.defaultLogger, logger)),
    ),
  ).then((value) => ({ logs, value }));
};

describe("FormatWindowQueries (Firestore)", () => {
  it("returns a present document", async () => {
    const { collection, db, doc } = buildMockDb({
      data: () => DOC,
      exists: true,
      id: "standard",
    });
    const result = await Effect.runPromise(makeFormatWindowQueries(db).getCurrent("standard"));

    expect(Option.getOrNull(result)).toEqual(DOC);
    expect(collection).toHaveBeenCalledWith("format_windows");
    expect(doc).toHaveBeenCalledWith("standard");
  });

  it("returns None for a missing document", async () => {
    const { db } = buildMockDb({ exists: false });
    const result = await Effect.runPromise(makeFormatWindowQueries(db).getCurrent("standard"));
    expect(Option.isNone(result)).toBe(true);
  });

  it("returns None and warns for a malformed document", async () => {
    const { db } = buildMockDb({
      data: () => ({ label: "TEF-30C" }),
      exists: true,
      id: "standard",
    });
    const { logs, value } = await captureWarnings(makeFormatWindowQueries(db).getCurrent("standard"));

    expect(Option.isNone(value)).toBe(true);
    expect(logs.some((line) => line.includes("format_windows") && line.includes("standard"))).toBe(true);
  });

  it("returns a typed error for a read failure", async () => {
    const get = vi.fn().mockRejectedValue(Object.assign(new Error("down"), { code: "UNAVAILABLE" }));
    const doc = vi.fn().mockReturnValue({ get });
    const collection = vi.fn().mockReturnValue({ doc });
    const db = { collection } as unknown as FirebaseFirestore.Firestore;

    const result = await Effect.runPromise(Effect.either(makeFormatWindowQueries(db).getCurrent("standard")));
    expect(result._tag).toBe("Left");
    if (result._tag === "Left") expect(result.left._tag).toBe("FirestoreConnectionError");
  });
});
