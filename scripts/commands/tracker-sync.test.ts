import type { BackfillOptions, BackfillReport } from "@pokedojo/db";

import { BackfillFailure } from "@pokedojo/db";
import { Effect, Option } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";

import { parseCommandArgs, subcommandNames } from "./test-cli.js";
import {
  announceTarget,
  handleTrackerSyncError,
  runTrackerSyncBackfill,
  trackerSyncBackfillCommand,
  trackerSyncCommand,
  writeBackfillReport,
} from "./tracker-sync.js";

const EMPTY_REPORT: BackfillReport = {
  duplicateGames: [],
  duplicates: 0,
  failed: 0,
  failures: [],
  orphaned: 0,
  orphanedGames: [],
  recorded: 0,
  scanned: 0,
  skipped: 0,
  undecodable: 0,
  workspaces: 0,
};

const makeReport = (overrides: Partial<BackfillReport> = {}): BackfillReport => ({
  ...EMPTY_REPORT,
  ...overrides,
});

const makeWriter = () => {
  const stderr: string[] = [];
  const stdout: string[] = [];
  let failed = false;
  return {
    failed: () => failed,
    stderr,
    stdout,
    writer: {
      fail: () => {
        failed = true;
      },
      stderr: (text: string) => {
        stderr.push(text);
      },
      stdout: (text: string) => {
        stdout.push(text);
      },
    },
  };
};

const ORIGINAL_ENV = {
  FIRESTORE_DATABASE_ID: process.env.FIRESTORE_DATABASE_ID,
  FIRESTORE_EMULATOR_HOST: process.env.FIRESTORE_EMULATOR_HOST,
  GOOGLE_CLOUD_PROJECT: process.env.GOOGLE_CLOUD_PROJECT,
};
const ORIGINAL_EXIT_CODE = process.exitCode;

afterEach(() => {
  for (const [key, value] of Object.entries(ORIGINAL_ENV)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  process.exitCode = ORIGINAL_EXIT_CODE;
  vi.restoreAllMocks();
});

describe("ops tracker-sync backfill-records", () => {
  it("registers the backfill-records subcommand", () => {
    expect(subcommandNames(trackerSyncCommand)).toEqual(["backfill-records"]);
  });

  it("parses defaults and explicit flags", async () => {
    const defaults = await parseCommandArgs(trackerSyncBackfillCommand, []);
    expect(defaults).toEqual({ dryRun: false, uid: Option.none() });

    const explicit = await parseCommandArgs(trackerSyncBackfillCommand, [
      "--dry-run",
      "--uid",
      "user-1",
    ]);
    expect(explicit).toEqual({ dryRun: true, uid: Option.some("user-1") });
  });

  it("announces the target project, database, and emulator or real Firestore", async () => {
    process.env.GOOGLE_CLOUD_PROJECT = "test-project";
    process.env.FIRESTORE_DATABASE_ID = "test-db";
    process.env.FIRESTORE_EMULATOR_HOST = "localhost:8080";
    const lines: string[] = [];

    await Effect.runPromise(announceTarget(true, (text) => lines.push(text)));

    expect(lines.join("")).toBe(
      "[dry-run] Reading from project=test-project database=test-db via emulator localhost:8080\n",
    );

    delete process.env.FIRESTORE_EMULATOR_HOST;
    await Effect.runPromise(announceTarget(false, (text) => lines.push(text)));

    expect(lines.join("")).toContain(
      "Writing to project=test-project database=test-db via REAL Firestore\n",
    );
  });

  it("dry-run report uses would-record wording and writes nothing", () => {
    const output = makeWriter();
    const report = makeReport({
      duplicateGames: [{ gameId: "g-dup", uid: "u1" }],
      duplicates: 1,
      orphaned: 1,
      orphanedGames: [{ gameId: "g-orphan", uid: "u2" }],
      recorded: 2,
      scanned: 4,
      skipped: 1,
      workspaces: 2,
    });

    writeBackfillReport(report, true, output.writer);

    expect(output.stdout.join("")).toContain(
      "[dry-run] workspaces=2 scanned=4 would record=2 skipped=1 duplicates=1 orphaned=1 undecodable=0 failed=0\n",
    );
    expect(output.stdout.join("")).toContain("  duplicate u1/g-dup\n");
    expect(output.stdout.join("")).toContain("  orphaned u2/g-orphan (deck missing)\n");
    expect(output.stderr).toEqual([]);
    expect(output.failed()).toBe(false);
  });

  it("apply report prints failures to stderr and marks the command failed", () => {
    const output = makeWriter();
    const report = makeReport({
      failed: 1,
      failures: [new BackfillFailure({ gameId: "g-bad", message: "decode failed", uid: "u3" })],
      recorded: 1,
      scanned: 2,
      workspaces: 1,
    });

    writeBackfillReport(report, false, output.writer);

    expect(output.stdout.join("")).toContain(
      "workspaces=1 scanned=2 recorded=1 skipped=0 duplicates=0 orphaned=0 undecodable=0 failed=1\n",
    );
    expect(output.stderr).toEqual(["  failed u3/g-bad: decode failed\n"]);
    expect(output.failed()).toBe(true);
  });

  it("forwards dryRun and uid to the backfill and reports the dry-run summary", async () => {
    const output = makeWriter();
    const calls: BackfillOptions[] = [];

    await Effect.runPromise(
      runTrackerSyncBackfill(
        { dryRun: true, uid: Option.some("user-1") },
        (options) => {
          calls.push(options);
          return Effect.succeed(makeReport({ recorded: 1, workspaces: 1 }));
        },
        output.writer,
      ),
    );

    expect(calls).toHaveLength(1);
    expect(calls[0]?.dryRun).toBe(true);
    expect(calls[0]?.uid).toEqual(Option.some("user-1"));
    expect(calls[0]?.storesFor("user-1")).toBeDefined();
    expect(output.stdout.join("")).toContain("[dry-run] Reading from");
    expect(output.stdout.join("")).toContain("would record=1");
    expect(output.failed()).toBe(false);
  });

  it("apply forwards dryRun false and no uid and reports the recorded summary", async () => {
    const output = makeWriter();
    const calls: BackfillOptions[] = [];
    process.env.FIRESTORE_EMULATOR_HOST = "";

    await Effect.runPromise(
      runTrackerSyncBackfill(
        { dryRun: false, uid: Option.none() },
        (options) => {
          calls.push(options);
          return Effect.succeed(makeReport({ recorded: 2, scanned: 2, workspaces: 1 }));
        },
        output.writer,
      ),
    );

    expect(calls).toHaveLength(1);
    expect(calls[0]?.dryRun).toBe(false);
    expect(calls[0]?.uid).toEqual(Option.none());
    expect(output.stdout.join("")).toContain("Writing to");
    expect(output.stdout.join("")).toContain("via REAL Firestore");
    expect(output.stdout.join("")).toContain("recorded=2");
    expect(output.failed()).toBe(false);
  });

  it("propagates a backfill failure without writing a report", async () => {
    const output = makeWriter();
    const exit = await Effect.runPromiseExit(
      runTrackerSyncBackfill(
        { dryRun: false, uid: Option.none() },
        () => Effect.fail({ message: "workspace listing failed" }),
        output.writer,
      ),
    );

    expect(exit._tag).toBe("Failure");
    expect(output.stdout.join("")).toContain("Writing to");
    expect(output.stdout.join("")).not.toContain("workspaces=");
    expect(output.stderr).toEqual([]);
    expect(output.failed()).toBe(false);
  });

  it("error handler writes the message to stderr and sets a failing exit code", async () => {
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    process.exitCode = undefined;

    await Effect.runPromise(handleTrackerSyncError({ message: "workspace listing failed" }));

    expect(stderrSpy).toHaveBeenCalledWith("workspace listing failed\n");
    expect(process.exitCode).toBe(1);
  });
});
