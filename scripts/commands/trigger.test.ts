import type { Exit } from "effect";

import { KNOWN_SOURCES } from "@pokedojo/ingest-framework";
import { Cause, Effect, Logger, Option } from "effect";
import { describe, expect, it } from "vitest";

import { parseCommandArgs } from "./test-cli.js";
import {
  resolveTriggerSources,
  runTrigger,
  triggerCommand,
  type TriggerDeps,
} from "./trigger.js";

const failureOf = <A, E>(exit: Exit.Exit<A, E>): E | undefined => {
  if (exit._tag !== "Failure") return undefined;
  const failure = Cause.failureOption(exit.cause);
  return Option.isSome(failure) ? failure.value : undefined;
};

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
const secondSource = KNOWN_SOURCES[1] ?? "";
const successSource = KNOWN_SOURCES[2] ?? "";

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

    const error = failureOf(exit);
    expect(error).toBeInstanceOf(Error);
    expect(error?.message).toContain("Unknown source: not-a-source");
    expect(fake.tokenCalls()).toBe(0);
    expect(fake.dispatched).toEqual([]);
    expect(logs.join("\n")).toContain("Unknown source: not-a-source");
    expect(logs.join("\n")).toContain(`Known sources: ${KNOWN_SOURCES.join(", ")}`);
  });

  it("fails for an unknown source in dry-run without authenticating or dispatching", async () => {
    const fake = makeDeps();
    const { logger, logs } = captureLogs();

    const exit = await Effect.runPromiseExit(
      runTrigger({ dryRun: true, source: "not-a-source" }, fake.deps).pipe(
        Effect.provide(logger),
      ),
    );

    const error = failureOf(exit);
    expect(error).toBeInstanceOf(Error);
    expect(error?.message).toContain("Unknown source: not-a-source");
    expect(fake.tokenCalls()).toBe(0);
    expect(fake.dispatched).toEqual([]);
    expect(logs.join("\n")).toContain("Unknown source: not-a-source");
    expect(logs.join("\n")).not.toContain("[DRY RUN] Would trigger:");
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
    const output = logs.join("\n");
    for (const source of KNOWN_SOURCES) {
      expect(output).toContain(`✓ ${source} → 200`);
    }
    expect(output).toContain(`Triggered ${KNOWN_SOURCES.length} source(s).`);
  });

  it("fails on a non-200 response while keeping the status output", async () => {
    const fake = makeDeps({ status: 500 });
    const { logger, logs } = captureLogs();

    const exit = await Effect.runPromiseExit(
      runTrigger({ dryRun: false, source: firstSource }, fake.deps).pipe(Effect.provide(logger)),
    );

    const error = failureOf(exit);
    expect(error).toBeInstanceOf(Error);
    expect(error?.message).toContain(`${firstSource} (500)`);
    expect(fake.dispatched).toEqual([{ source: firstSource, token: "token-123" }]);
    expect(logs.join("\n")).toContain(`✗ ${firstSource} → 500`);
    expect(logs.join("\n")).toContain("Triggered 1 source(s) with 1 failure(s).");
  });

  it("fails when an all-source dispatch has multiple failures and reports every source", async () => {
    const fake = makeDeps({
      statusFor: (source) => {
        if (source === firstSource) return 500;
        if (source === secondSource) return 503;
        return 200;
      },
    });
    const { logger, logs } = captureLogs();

    const exit = await Effect.runPromiseExit(
      runTrigger({ dryRun: false, source: "all" }, fake.deps).pipe(Effect.provide(logger)),
    );

    const error = failureOf(exit);
    expect(error).toBeInstanceOf(Error);
    expect(error?.message).toContain(`${firstSource} (500)`);
    expect(error?.message).toContain(`${secondSource} (503)`);
    expect(error?.message).not.toContain(successSource);
    expect(fake.dispatched.map((entry) => entry.source)).toEqual([...KNOWN_SOURCES]);
    const output = logs.join("\n");
    expect(output).toContain(`✗ ${firstSource} → 500`);
    expect(output).toContain(`✗ ${secondSource} → 503`);
    expect(output).toContain(`✓ ${successSource} → 200`);
    expect(output).toContain(
      `Triggered ${String(KNOWN_SOURCES.length)} source(s) with 2 failure(s).`,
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
