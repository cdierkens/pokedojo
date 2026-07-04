import type { Source } from "@pokedojo/ingest-framework/src/source.js";

import { UnknownSourceError } from "@pokedojo/ingest-framework";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { makeSourceRegistry, SourceRegistry } from "./registry.js";

describe("SourceRegistry", () => {
  const mockSource: Source = {
    discover: () => Effect.succeed([]),
    displayName: "Test Source",
    name: "test-source",
    work: () => Effect.succeed({ rowsWritten: 0 }),
  };

  it("returns registered source", async () => {
    const registry = makeSourceRegistry({ "test-source": mockSource });
    const program = Effect.gen(function* () {
      const reg = yield* SourceRegistry;
      return yield* reg.get("test-source");
    }).pipe(Effect.provide(registry));

    const source = await Effect.runPromise(program);
    expect(source).toBe(mockSource);
  });

  it("fails with UnknownSourceError for unregistered source", async () => {
    const registry = makeSourceRegistry({});
    const program = Effect.gen(function* () {
      const reg = yield* SourceRegistry;
      return yield* reg.get("unknown");
    }).pipe(Effect.provide(registry));

    const result = await Effect.runPromise(Effect.either(program));
    expect(result._tag).toBe("Left");
    if (result._tag === "Left") {
      expect(result.left).toBeInstanceOf(UnknownSourceError);
      expect(result.left.source).toBe("unknown");
    }
  });

  it("handles multiple registered sources", async () => {
    const source1 = { ...mockSource };
    const source2 = { ...mockSource };
    const registry = makeSourceRegistry({ s1: source1, s2: source2 });

    const program = Effect.gen(function* () {
      const reg = yield* SourceRegistry;
      const a = yield* reg.get("s1");
      const b = yield* reg.get("s2");
      return [a, b];
    }).pipe(Effect.provide(registry));

    const [a, b] = await Effect.runPromise(program);
    expect(a).toBe(source1);
    expect(b).toBe(source2);
  });
});
