/**
 * Integration test: proves the decode policy holds against a *real*
 * Firestore emulator round-trip, not a mocked `doc.data()`. This is the
 * "does the SDK actually behave the way the mocks assume" proof the unit
 * tests (which fake `db.collection().doc().get()`) can't provide.
 *
 * Requires the Firestore emulator running with FIRESTORE_EMULATOR_HOST set
 * (see scripts/with-firebase-emulators.sh). Run via `pnpm test:integration`.
 */
import type { GlossaryDoc } from "@pokedojo/types";

import { Effect, Logger, LogLevel } from "effect";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { getDb } from "../firestore.js";
import { makeCardFunctionQueries } from "./card-functions-firestore.js";
import { makeGlossaryQueries } from "./glossary-firestore.js";

const hasEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const describeEmulator = hasEmulator ? describe : describe.skip;
async function runCapturingWarnings<A, E>(
  effect: Effect.Effect<A, E>,
): Promise<{ readonly logs: readonly string[]; readonly value: A }> {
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

const db = getDb();
const suffix = randomUUID().slice(0, 8);

const GOOD_CARD_ID = `decode-policy-good-${suffix}`;
const BAD_CARD_ID = `decode-policy-bad-${suffix}`;
const GOOD_GLOSSARY_ID = `decode-policy-good-${suffix}`;
const BAD_GLOSSARY_ID = `decode-policy-bad-${suffix}`;

const GOOD_GLOSSARY_DOC: GlossaryDoc = {
  aliases: ["gust", "gusting"],
  categories: ["mechanic"],
  confidence: "verified",
  contentMode: "plain",
  createdAt: "2026-06-02T00:00:00Z",
  definition: "Forcing an opponent's benched Pokémon into the active position.",
  frequency: 42,
  id: GOOD_GLOSSARY_ID,
  lastRefinedAt: "2026-06-02T12:00:00Z",
  name: "Gusting",
  related: [],
  sourceRefs: [],
  usageContexts: [],
  weight: 0.5,
};

describeEmulator("Firestore decode policy (emulator)", () => {
  beforeAll(async () => {
    await db.collection("card_functions").doc(GOOD_CARD_ID).set({
      cardId: GOOD_CARD_ID,
      classifiedAt: "2026-08-18T00:00:00Z",
      classifiedBy: "seed",
      entries: [
        {
          confidence: 0.9,
          function: "draw",
          primary: true,
          scope: null,
          source: "supporter",
          strength: 0.9,
          target: "energy",
        },
      ],
      functions: ["draw"],
    });
    // Missing required fields (classifiedAt/classifiedBy/functions) — a real
    // malformed document, not a hand-built plain object.
    await db.collection("card_functions").doc(BAD_CARD_ID).set({
      cardId: BAD_CARD_ID,
      entries: "not-an-array",
    });

    await db.collection("glossary").doc(GOOD_GLOSSARY_ID).set({ ...GOOD_GLOSSARY_DOC });
    await db.collection("glossary").doc(BAD_GLOSSARY_ID).set({
      id: BAD_GLOSSARY_ID,
      name: "Broken Term",
      // missing every other required field
    });
  });

  afterAll(async () => {
    await Effect.runPromise(
      Effect.all(
        [
          Effect.promise(() => db.collection("card_functions").doc(GOOD_CARD_ID).delete()),
          Effect.promise(() => db.collection("card_functions").doc(BAD_CARD_ID).delete()),
          Effect.promise(() => db.collection("glossary").doc(GOOD_GLOSSARY_ID).delete()),
          Effect.promise(() => db.collection("glossary").doc(BAD_GLOSSARY_ID).delete()),
        ],
        { concurrency: "unbounded" },
      ),
    );
  });

  it("decodes a well-formed card_functions document round-tripped through the emulator", async () => {
    const queries = makeCardFunctionQueries(db);
    const result = await Effect.runPromise(queries.getForCard(GOOD_CARD_ID));
    expect(result?.entries.map((e) => e.function)).toEqual(["draw"]);
  });

  it("drops a malformed card_functions document, logging the real operation", async () => {
    const queries = makeCardFunctionQueries(db);
    const { logs, value } = await runCapturingWarnings(queries.getForCard(BAD_CARD_ID));
    expect(value).toBeNull();
    expect(logs).toHaveLength(1);
    expect(logs[0]).toContain(BAD_CARD_ID);
    expect(logs[0]).toContain("cardFunctions.getForCard");
  });

  it("decodes a well-formed glossary document round-tripped through the emulator", async () => {
    const queries = makeGlossaryQueries(db);
    const result = await Effect.runPromise(queries.getById(GOOD_GLOSSARY_ID));
    expect(result.name).toBe("Gusting");
  });

  it("surfaces a typed FirestoreDecodeError for a malformed glossary document", async () => {
    const queries = makeGlossaryQueries(db);
    const exit = await Effect.runPromiseExit(queries.getById(BAD_GLOSSARY_ID));
    expect(exit._tag).toBe("Failure");
    if (exit._tag === "Failure") {
      const failure = exit.cause._tag === "Fail" ? exit.cause.error : null;
      expect(failure?._tag).toBe("FirestoreDecodeError");
    }
  });

  it("drops the malformed glossary document from list() while keeping the well-formed one", async () => {
    const queries = makeGlossaryQueries(db);
    const terms = await Effect.runPromise(queries.list());
    const ids = terms.map((t) => t.id);
    expect(ids).toContain(GOOD_GLOSSARY_ID);
    expect(ids).not.toContain(BAD_GLOSSARY_ID);
  });
});
