import { KNOWN_SOURCES } from "@pokedojo/ingest-framework";
import { Effect, Logger } from "effect";
import { describe, expect, it } from "vitest";

import { parseCommandArgs } from "./test-cli.js";
import {
  resolveTriggerSources,
  runTrigger,
  triggerCommand,
  type TriggerDeps,
} from "./trigger.js";

const captureLogs = () => {
  const logs: string[] = [];
  const logger = Logger.replace(
    Logger.defaultLogger,
    Logger.make(({ message }) => {
      logs.push(Array.isArray(message) ? message.map(String).join(" ") : String(message));
    }),
  );
  return { logger, logs };
};

const makeDeps = (options: { status?: number; statusFor?: (source: string) => number } = {}) => {
  const dispatched: { source: string; token: string }[] = [];
  let tokenCalls = 0;
  const deps: TriggerDeps = {
    dispatchSource: (source, token) => {
      dispatched.push({ source, token });
      return Effect.succeed({ source, status: options.statusFor?.(source) ?? options.status ?? 200 });
    },
    getIdentityToken: () => {
      tokenCalls++;
      return Effect.succeed("token-123");
    },
  };
  return { deps, dispatched, tokenCalls: () => tokenCalls };
};

const firstSource = KNOWN_SOURCES[0] ?? "";

describe("ops trigger", () => {
  it("parses the source argument and dry-run flag", async () => {
    expect(await parseCommandArgs(triggerCommand, ["tcgdex"])).toEqual({
      dryRun: false,
      source: "tcgdex",
    });
    expect(await parseCommandArgs(triggerCommand, ["all", "--dry-run"])).toEqual({
      dryRun: true,
      source: "all",
    });
  });

  it("resolves all known sources and rejects unknown names", () => {
    expect(resolveTriggerSources("all")).toEqual({
      _tag: "Ok",
      sources: [...KNOWN_SOURCES],
    });
    expect(resolveTriggerSources(firstSource)).toEqual({
      _tag: "Ok",
      sources: [firstSource],
    });
    expect(resolveTriggerSources("not-a-source")).toEqual({
      _tag: "Unknown",
      source: "not-a-source",
    });
  });

  it("fails without authenticating for an unknown source", async () => {
    const fake = makeDeps();
    const { logger, logs } = captureLogs();

    const exit = await Effect.runPromiseExit(
      runTrigger({ dryRun: false, source: "not-a-source" }, fake.deps).pipe(
        Effect.provide(logger),
      ),
    );

    expect(exit._tag).toBe("Failure");
    if (exit._tag === "Failure" && exit.cause._tag === "Fail") {
      expect(exit.cause.error).toBeInstanceOf(Error);
      if (exit.cause.error instanceof Error) {
        expect(exit.cause.error.message).toContain("Unknown source: not-a-source");
      }
    }
    expect(fake.tokenCalls()).toBe(0);
    expect(fake.dispatched).toEqual([]);
    expect(logs.join("\n")).toContain("Unknown source: not-a-source");
    expect(logs.join("\n")).toContain(`Known sources: ${KNOWN_SOURCES.join(", ")}`);
  });

  it("dry-run expands all and dispatches nothing", async () => {
    const fake = makeDeps();
    const { logger, logs } = captureLogs();

    await Effect.runPromise(
      runTrigger({ dryRun: true, source: "all" }, fake.deps).pipe(Effect.provide(logger)),
    );

    expect(fake.tokenCalls()).toBe(0);
    expect(fake.dispatched).toEqual([]);
    expect(logs.join("\n")).toContain(`[DRY RUN] Would trigger: ${KNOWN_SOURCES.join(", ")}`);
  });

  it("apply authenticates once and dispatches a single selected source", async () => {
    const fake = makeDeps({ status: 200 });
    const { logger, logs } = captureLogs();

    await Effect.runPromise(
      runTrigger({ dryRun: false, source: firstSource }, fake.deps).pipe(Effect.provide(logger)),
    );

    expect(fake.tokenCalls()).toBe(1);
    expect(fake.dispatched).toEqual([{ source: firstSource, token: "token-123" }]);
    expect(logs.join("\n")).toContain("Authenticating with gcloud...");
    expect(logs.join("\n")).toContain(`✓ ${firstSource} → 200`);
    expect(logs.join("\n")).toContain("Triggered 1 source(s).");
  });

  it("apply with all authenticates once and dispatches every known source", async () => {
    const fake = makeDeps({ status: 200 });
    const { logger, logs } = captureLogs();

    await Effect.runPromise(
      runTrigger({ dryRun: false, source: "all" }, fake.deps).pipe(Effect.provide(logger)),
    );

    expect(fake.tokenCalls()).toBe(1);
    expect(fake.dispatched.map((entry) => entry.source)).toEqual([...KNOWN_SOURCES]);
    expect(logs.join("\n")).toContain(`Triggered ${KNOWN_SOURCES.length} source(s).`);
  });

  it("fails on a non-200 response while keeping the status output", async () => {
    const fake = makeDeps({ status: 500 });
    const { logger, logs } = captureLogs();

    const exit = await Effect.runPromiseExit(
      runTrigger({ dryRun: false, source: firstSource }, fake.deps).pipe(Effect.provide(logger)),
    );

    expect(exit._tag).toBe("Failure");
    if (exit._tag === "Failure" && exit.cause._tag === "Fail") {
      expect(exit.cause.error).toBeInstanceOf(Error);
      if (exit.cause.error instanceof Error) {
        expect(exit.cause.error.message).toContain(`${firstSource} (500)`);
      }
    }
    expect(fake.dispatched).toEqual([{ source: firstSource, token: "token-123" }]);
    expect(logs.join("\n")).toContain(`✗ ${firstSource} → 500`);
    expect(logs.join("\n")).toContain("Triggered 1 source(s) with 1 failure(s).");
  });

  it("fails when an all-source dispatch has a mix of successes and failures", async () => {
    const fake = makeDeps({
      statusFor: (source) => (source === firstSource ? 500 : 200),
    });
    const { logger, logs } = captureLogs();

    const exit = await Effect.runPromiseExit(
      runTrigger({ dryRun: false, source: "all" }, fake.deps).pipe(Effect.provide(logger)),
    );

    expect(exit._tag).toBe("Failure");
    if (exit._tag === "Failure" && exit.cause._tag === "Fail") {
      expect(exit.cause.error).toBeInstanceOf(Error);
      if (exit.cause.error instanceof Error) {
        expect(exit.cause.error.message).toContain(`${firstSource} (500)`);
      }
    }
    expect(fake.dispatched.map((entry) => entry.source)).toEqual([...KNOWN_SOURCES]);
    expect(logs.join("\n")).toContain(`✗ ${firstSource} → 500`);
    expect(logs.join("\n")).toContain(
      `Triggered ${String(KNOWN_SOURCES.length)} source(s) with 1 failure(s).`,
    );
  });

  it("propagates token failures without dispatching", async () => {
    const dispatched: string[] = [];
    const deps: TriggerDeps = {
      dispatchSource: (source) => {
        dispatched.push(source);
        return Effect.succeed({ source, status: 200 });
      },
      getIdentityToken: () => Effect.fail(new Error("Failed to get gcloud identity token")),
    };
    const { logger } = captureLogs();

    const exit = await Effect.runPromiseExit(
      runTrigger({ dryRun: false, source: firstSource }, deps).pipe(Effect.provide(logger)),
    );

    expect(exit._tag).toBe("Failure");
    expect(dispatched).toEqual([]);
  });

  it("propagates dispatch failures", async () => {
    const deps: TriggerDeps = {
      dispatchSource: (source) => Effect.fail(new Error(`Dispatch failed for ${source}`)),
      getIdentityToken: () => Effect.succeed("token-123"),
    };
    const { logger } = captureLogs();

    const exit = await Effect.runPromiseExit(
      runTrigger({ dryRun: false, source: firstSource }, deps).pipe(Effect.provide(logger)),
    );

    expect(exit._tag).toBe("Failure");
  });
});
