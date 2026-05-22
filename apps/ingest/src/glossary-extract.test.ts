import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import * as Effect from "effect/Effect";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { GlossaryExtractService, GlossaryExtractServiceLive } from "./glossary-extract.js";

describe("GlossaryExtractService", () => {
  let tmpDir: string;

  beforeAll(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "glossary-test-"));
  });

  afterAll(() => {
    fs.rmSync(tmpDir, { force: true, recursive: true });
  });

  it("should extract terms from markdown files in a directory", async () => {
    fs.writeFileSync(path.join(tmpDir, "guide.md"), `
# Deck Building Guide

Sequencing is critical. Good sequencing means playing draw cards before discards.
Prize mapping should be done before the game starts.
    `);

    fs.writeFileSync(path.join(tmpDir, "strategy.md"), `
# Strategy Guide

Uptrading is the key to winning. Always look for uptrade opportunities.
Board state awareness is essential for good play.
    `);

    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const service = yield* GlossaryExtractService;
        return yield* service.extractGlossaryFromDirectory(tmpDir);
      }).pipe(
        Effect.provide(GlossaryExtractServiceLive),
        Effect.provide(NodeFileSystem.layer),
      ),
    );

    expect(result.length).toBeGreaterThan(0);
    const sequencing = result.find((t) => t.name === "Sequencing");
    expect(sequencing).toBeDefined();
    expect(sequencing!.frequency).toBe(2);
  });

  it("should recursively find markdown files in subdirectories", async () => {
    const subDir = path.join(tmpDir, "subdir");
    fs.mkdirSync(subDir, { recursive: true });
    fs.writeFileSync(path.join(subDir, "nested.md"), `
# Nested Guide

Thinning your deck is important. Deck thinning increases consistency.
    `);

    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const service = yield* GlossaryExtractService;
        return yield* service.extractGlossaryFromDirectory(tmpDir);
      }).pipe(
        Effect.provide(GlossaryExtractServiceLive),
        Effect.provide(NodeFileSystem.layer),
      ),
    );

    const thinning = result.find((t) => t.name === "Thinning");
    expect(thinning).toBeDefined();
    expect(thinning!.frequency).toBe(2);
  });

  it("should fail with GlossaryExtractError for non-existent directory", async () => {
    const result = await Effect.runPromiseExit(
      Effect.gen(function* () {
        const service = yield* GlossaryExtractService;
        return yield* service.extractGlossaryFromDirectory("/nonexistent/path");
      }).pipe(
        Effect.provide(GlossaryExtractServiceLive),
        Effect.provide(NodeFileSystem.layer),
      ),
    );

    expect(result._tag).toBe("Failure");
  });

  it("should calculate weights correctly", async () => {
    fs.writeFileSync(path.join(tmpDir, "weights.md"), `
Sequencing sequencing sequencing.
Prize mapping.
    `);

    const result = await Effect.runPromise(
      Effect.gen(function* () {
        const service = yield* GlossaryExtractService;
        return yield* service.extractGlossaryFromDirectory(tmpDir);
      }).pipe(
        Effect.provide(GlossaryExtractServiceLive),
        Effect.provide(NodeFileSystem.layer),
      ),
    );

    const sequencing = result.find((t) => t.name === "Sequencing");
    const prizeMapping = result.find((t) => t.name === "Prize Mapping");

    expect(sequencing!.weight).toBeGreaterThan(prizeMapping!.weight);
  });
});
