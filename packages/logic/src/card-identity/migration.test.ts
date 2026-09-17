import { Effect, Either } from "effect";
import { describe, expect, it } from "vitest";

import { findMigrationCollisions, planCardIdMigration } from "./migration.js";

describe("planCardIdMigration", () => {
  it("maps a card doc to its TCGdex card doc id", async () => {
    const result = await Effect.runPromise(planCardIdMigration("SSP-076", { localId: "076", setId: "sv08" }));
    expect(result).toBe("sv08-076");
  });

  it("fails when setId is missing", async () => {
    const result = await Effect.runPromise(Effect.either(planCardIdMigration("SSP-076", { localId: "076" })));
    expect(Either.isLeft(result)).toBe(true);
    if (Either.isLeft(result)) expect(result.left.reason).toBe("missing-setId");
  });

  it("fails when localId is missing", async () => {
    const result = await Effect.runPromise(Effect.either(planCardIdMigration("SSP-076", { setId: "sv08" })));
    expect(Either.isLeft(result)).toBe(true);
    if (Either.isLeft(result)) expect(result.left.reason).toBe("missing-localId");
  });

  it("fails when setId is blank", async () => {
    const result = await Effect.runPromise(Effect.either(planCardIdMigration("SSP-076", { localId: "076", setId: "" })));
    expect(Either.isLeft(result)).toBe(true);
    if (Either.isLeft(result)) expect(result.left.reason).toBe("unknown-set");
  });
});

describe("findMigrationCollisions", () => {
  it("reports new ids claimed by more than one legacy doc", () => {
    const map = new Map([
      ["SSP-076", "sv08-076"],
      ["SSP-76", "sv08-076"],
      ["TWM-130", "sv06-130"],
    ]);
    expect(findMigrationCollisions(map)).toEqual([{ newId: "sv08-076", oldIds: ["SSP-076", "SSP-76"] }]);
  });

  it("ignores the already-migrated twin of a legacy doc", () => {
    const map = new Map([
      ["SSP-076", "sv08-076"],
      ["sv08-076", "sv08-076"],
    ]);
    expect(findMigrationCollisions(map)).toEqual([]);
  });
});
