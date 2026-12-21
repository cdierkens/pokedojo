import { FileSystem, Path } from "@effect/platform";
import { Effect, Layer, Option } from "effect";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  battleLogsCommand,
  battleLogsParseCommand,
  battleLogsWatchCommand,
  handleBattleLogsError,
  parseBattleLogFile,
} from "./battle-logs.js";
import { parseCommandArgs, subcommandNames } from "./test-cli.js";

const FIXTURE = readFileSync(
  new URL(
    "../../packages/logic/src/game-log/__tests__/fixtures/slowking-vs-beedrill.log",
    import.meta.url,
  ),
  "utf8",
);

const makeHarness = (options: { readContent?: string; readMissing?: boolean } = {}) => {
  const writes: { content: string; path: string }[] = [];
  const writeFileString: FileSystem.FileSystem["writeFileString"] = (path, content) =>
    Effect.sync(() => {
      writes.push({ content, path });
    });
  const fs = options.readMissing === true
    ? FileSystem.makeNoop({ writeFileString })
    : FileSystem.makeNoop({
      readFileString: () => Effect.succeed(options.readContent ?? FIXTURE),
      writeFileString,
    });
  return { fileSystem: Layer.succeed(FileSystem.FileSystem, fs), writes };
};

const runParse = (
  harness: ReturnType<typeof makeHarness>,
  options: {
    file?: string;
    json?: boolean;
    name?: Option.Option<string>;
    out?: Option.Option<string>;
  } = {},
) => {
  const stdout: string[] = [];
  const exit = Effect.runPromiseExit(
    parseBattleLogFile(
      {
        file: options.file ?? "/logs/match.txt",
        json: options.json ?? false,
        name: options.name ?? Option.none(),
        out: options.out ?? Option.none(),
      },
      { stdout: (text) => stdout.push(text) },
    ).pipe(
      Effect.provide(harness.fileSystem),
      Effect.provide(Path.layer),
    ),
  );
  return { exit, stdout };
};

const ORIGINAL_EXIT_CODE = process.exitCode;

afterEach(() => {
  process.exitCode = ORIGINAL_EXIT_CODE;
  vi.restoreAllMocks();
});

describe("ops battle-logs", () => {
  it("registers parse and watch subcommands", () => {
    expect(subcommandNames(battleLogsCommand)).toEqual(["parse", "watch"]);
  });

  it("parses the parse subcommand arguments and options", async () => {
    expect(await parseCommandArgs(battleLogsParseCommand, ["match.txt"])).toEqual({
      file: "match.txt",
      json: false,
      name: Option.none(),
      out: Option.none(),
    });
    expect(
      await parseCommandArgs(battleLogsParseCommand, [
        "match.txt",
        "--name",
        "cdierkens",
        "--out",
        "/tmp/out",
        "--json",
      ]),
    ).toEqual({
      file: "match.txt",
      json: true,
      name: Option.some("cdierkens"),
      out: Option.some("/tmp/out"),
    });
  });

  it("parses the watch subcommand arguments and options", async () => {
    expect(await parseCommandArgs(battleLogsWatchCommand, [])).toEqual({
      dir: `${homedir()}/.ptcgl-battle-logs`,
      name: Option.none(),
    });
    expect(
      await parseCommandArgs(battleLogsWatchCommand, ["--dir", "/tmp/logs", "--name", "me"]),
    ).toEqual({
      dir: "/tmp/logs",
      name: Option.some("me"),
    });
  });

  it("prints parsed JSON without writing a file in --json mode", async () => {
    const harness = makeHarness();
    const { exit, stdout } = runParse(harness, { json: true });

    const result = await exit;
    expect(result._tag).toBe("Success");
    expect(harness.writes).toEqual([]);
    expect(stdout).toHaveLength(1);
    const raw = stdout[0] ?? "";
    expect(raw.endsWith("\n")).toBe(true);
    const output: unknown = JSON.parse(raw);
    expect(output).toMatchObject({
      locale: "en",
      opponentName: "Wonder_Squid",
      playerName: "cdierkens",
    });
  });

  it("writes a sibling JSON file next to the input by default", async () => {
    const harness = makeHarness();
    const { exit, stdout } = runParse(harness, { name: Option.some("cdierkens") });

    const result = await exit;
    expect(result._tag).toBe("Success");
    expect(harness.writes).toHaveLength(1);
    expect(harness.writes[0]?.path).toBe("/logs/match.json");
    expect(harness.writes[0]?.content.endsWith("\n")).toBe(true);
    const output: unknown = JSON.parse(harness.writes[0]?.content ?? "");
    expect(output).toMatchObject({ playerName: "cdierkens" });
    expect(stdout.join("")).toContain("(cdierkens vs Wonder_Squid)\n");
  });

  it("writes into --out when provided", async () => {
    const harness = makeHarness();
    const { exit } = runParse(harness, { out: Option.some("/tmp/out") });

    const result = await exit;
    expect(result._tag).toBe("Success");
    expect(harness.writes[0]?.path).toBe("/tmp/out/match.json");
  });

  it("fails with an I/O error and writes nothing when the input cannot be read", async () => {
    const harness = makeHarness({ readMissing: true });
    const { exit } = runParse(harness);

    const result = await exit;
    expect(result._tag).toBe("Failure");
    if (result._tag === "Failure" && result.cause._tag === "Fail") {
      expect(result.cause.error).toMatchObject({ _tag: "BattleLogIoError", action: "read" });
    }
    expect(harness.writes).toEqual([]);
  });

  it("fails on an unparseable log and writes nothing", async () => {
    const harness = makeHarness({
      readContent: "Setup\ncdierkens performed some unknown ritual.\n",
    });
    const { exit } = runParse(harness);

    const result = await exit;
    expect(result._tag).toBe("Failure");
    expect(harness.writes).toEqual([]);
  });

  it("error handler writes to stderr and sets a failing exit code", async () => {
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    process.exitCode = undefined;

    await Effect.runPromise(handleBattleLogsError(new Error("boom")));

    expect(stderrSpy).toHaveBeenCalledWith("boom\n");
    expect(process.exitCode).toBe(1);
  });
});
