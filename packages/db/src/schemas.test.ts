import * as S from "effect/Schema";
import { describe, expect, it } from "vitest";

import { ScenarioDocSchema, UserProgressDocSchema } from "./schemas.js";

// These tests exercise the schema shapes directly (required fields, excess-
// property handling) rather than the app's Firestore-document read path —
// synchronous decode here is a schema-definition unit test, not a reader.
const decodeScenarioDoc = S.decodeUnknownSync(ScenarioDocSchema, { onExcessProperty: "ignore" });
const decodeUserProgressDoc = S.decodeUnknownSync(UserProgressDocSchema, { onExcessProperty: "ignore" });

describe("ScenarioDocSchema", () => {
  const validDoc = {
    _id: "scenario-001",
    description: "Analyze your opening hand for consistency",
    environment: "prod" as const,
    gymSlug: "card-chain",
    order: 1,
    slug: "opening-hand-analysis",
    steps: [{ boardState: { active: "Charizard ex" } }],
    title: "Opening Hand Analysis",
    version: 2,
  };

  it("decodes a valid scenario document", () => {
    const result = decodeScenarioDoc(validDoc);
    expect(result._id).toBe("scenario-001");
    expect(result.slug).toBe("opening-hand-analysis");
    expect(result.gymSlug).toBe("card-chain");
    expect(result.steps).toHaveLength(1);
  });

  it("decodes with only required fields", () => {
    const minimal = { _id: "s-min", gymSlug: "basics", slug: "test-scenario" };
    const result = decodeScenarioDoc(minimal);
    expect(result._id).toBe("s-min");
    expect(result.title).toBeUndefined();
    expect(result.steps).toBeUndefined();
  });

  it("ignores excess Firestore metadata fields", () => {
    const withExtras = {
      ...validDoc,
      _seededAt: "2024-06-01T00:00:00Z",
      createdAt: { seconds: 1717200000 },
      updatedAt: { seconds: 1717200000 },
    };
    const result = decodeScenarioDoc(withExtras);
    expect(result._id).toBe("scenario-001");
    expect(result).not.toHaveProperty("_seededAt");
    expect(result).not.toHaveProperty("createdAt");
  });

  it("throws on missing required field _id", () => {
    expect(() => decodeScenarioDoc({ gymSlug: "x", slug: "y" })).toThrow();
  });

  it("throws on missing required field gymSlug", () => {
    expect(() => decodeScenarioDoc({ _id: "x", slug: "y" })).toThrow();
  });

  it("throws on missing required field slug", () => {
    expect(() => decodeScenarioDoc({ _id: "x", gymSlug: "y" })).toThrow();
  });

  it("throws on invalid environment value", () => {
    expect(() => decodeScenarioDoc({ ...validDoc, environment: "staging" })).toThrow();
  });

  it("throws on non-object input", () => {
    expect(() => decodeScenarioDoc(null)).toThrow();
    expect(() => decodeScenarioDoc("string")).toThrow();
    expect(() => decodeScenarioDoc(42)).toThrow();
  });
});

describe("UserProgressDocSchema", () => {
  const validProgress = {
    completed: true,
    completedAt: { seconds: 1717200000 },
    environment: "prod" as const,
    scenarioSlug: "opening-hand-analysis",
    sessionId: "sess-abc-123",
    snapshot: { choices: ["a", "b"], currentStep: 3 },
  };

  it("decodes a valid progress document", () => {
    const result = decodeUserProgressDoc(validProgress);
    expect(result.completed).toBe(true);
    expect(result.sessionId).toBe("sess-abc-123");
    expect(result.scenarioSlug).toBe("opening-hand-analysis");
    expect(result.snapshot).toEqual({ choices: ["a", "b"], currentStep: 3 });
  });

  it("decodes with null completedAt and snapshot", () => {
    const incomplete = {
      completed: false,
      completedAt: null,
      scenarioSlug: "mid-turn-chain",
      sessionId: "sess-xyz",
      snapshot: null,
    };
    const result = decodeUserProgressDoc(incomplete);
    expect(result.completed).toBe(false);
    expect(result.completedAt).toBeNull();
    expect(result.snapshot).toBeNull();
  });

  it("ignores excess metadata fields", () => {
    const withExtras = { ...validProgress, _version: 3, updatedAt: "2024-06-01" };
    const result = decodeUserProgressDoc(withExtras);
    expect(result).not.toHaveProperty("updatedAt");
    expect(result).not.toHaveProperty("_version");
  });

  it("throws on missing required field completed", () => {
    const { completed: _, ...rest } = validProgress;
    expect(() => decodeUserProgressDoc(rest)).toThrow();
  });

  it("throws on missing required field sessionId", () => {
    const { sessionId: _, ...rest } = validProgress;
    expect(() => decodeUserProgressDoc(rest)).toThrow();
  });

  it("throws on wrong type for completed (string instead of boolean)", () => {
    expect(() => decodeUserProgressDoc({ ...validProgress, completed: "yes" })).toThrow();
  });

  it("throws on non-object input", () => {
    expect(() => decodeUserProgressDoc(undefined)).toThrow();
    expect(() => decodeUserProgressDoc([])).toThrow();
  });
});
