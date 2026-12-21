import type { SetCatalogQueryError, SetDoc } from "@pokedojo/db";

import { FileSystem, HttpClient, Path } from "@effect/platform";
import { FirestoreDecodeError, SetCatalogQueries } from "@pokedojo/db";
import {
  renderSetCatalogModule,
  SET_CATALOG,
  type SetCatalogEntry,
} from "@pokedojo/logic";
import { Effect, Layer, Option } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  CoverageLoadError,
  handleSetCatalogError,
  runSetCatalog,
  setCatalogCommand,
  SetCatalogStaleError,
} from "./set-catalog.js";
import { parseCommandArgs } from "./test-cli.js";

const setDocFromCatalog = (entry: SetCatalogEntry): SetDoc => ({
  cardCount: entry.cardCount,
  era: entry.era,
  id: entry.tcgdexId,
  liveCode: entry.liveCode,
  name: entry.name,
  paddingWidth: entry.paddingWidth,
  releaseDate: entry.releaseDate,
  tcgdexId: entry.tcgdexId,
});

const coverageFromCatalog = (entries: readonly SetCatalogEntry[]): string => {
  const imageKeys: Record<string, string> = {};
  for (const entry of entries) {
    if (entry.selfHosted) imageKeys[`${entry.tcgdexId}-1`] = "key";
  }
  return JSON.stringify({ imageKeys });
};

const makeHarness = (options: {
  coverageContent?: string;
  sets?: readonly SetDoc[];
  setsFailure?: Effect.Effect<readonly SetDoc[], SetCatalogQueryError>;
} = {}) => {
  const writes: { data: string; path: string }[] = [];
  const sets = options.sets ?? SET_CATALOG.map(setDocFromCatalog);
  const coverageContent = options.coverageContent ?? coverageFromCatalog(SET_CATALOG);
  const queries = Layer.succeed(SetCatalogQueries, {
    listAll: () => options.setsFailure ?? Effect.succeed(sets),
  });
  const fileSystem = Layer.succeed(
    FileSystem.FileSystem,
    FileSystem.makeNoop({
      readFileString: () => Effect.succeed(coverageContent),
      writeFileString: (path, data) =>
        Effect.sync(() => {
          writes.push({ data, path });
        }),
    }),
  );
  const httpClient = Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make(() => Effect.die("unexpected HTTP call")),
  );
  const layers = Layer.mergeAll(queries, fileSystem, Path.layer, httpClient);
  const run = (args: { check?: boolean; coverage?: Option.Option<string> } = {}) =>
    Effect.runPromiseExit(
      runSetCatalog({
        check: args.check ?? false,
        coverage: args.coverage ?? Option.some("coverage.json"),
      }).pipe(Effect.provide(layers)),
    );
  return { run, writes };
};

const errorOf = (exit: Awaited<ReturnType<ReturnType<typeof makeHarness>["run"]>>) => {
  expect(exit._tag).toBe("Failure");
  if (exit._tag !== "Failure" || exit.cause._tag !== "Fail") return null;
  return exit.cause.error;
};

const ORIGINAL_EXIT_CODE = process.exitCode;

afterEach(() => {
  process.exitCode = ORIGINAL_EXIT_CODE;
  vi.restoreAllMocks();
});

describe("ops set-catalog", () => {
  it("parses defaults and explicit flags", async () => {
    expect(await parseCommandArgs(setCatalogCommand, [])).toEqual({
      check: false,
      coverage: Option.none(),
    });
    expect(
      await parseCommandArgs(setCatalogCommand, ["--check", "--coverage", "coverage.json"]),
    ).toEqual({
      check: true,
      coverage: Option.some("coverage.json"),
    });
  });

  it("--check succeeds and writes nothing when the committed catalog is current", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const harness = makeHarness();

    const exit = await harness.run({ check: true });

    expect(exit._tag).toBe("Success");
    expect(harness.writes).toEqual([]);
    expect(logSpy).toHaveBeenCalledWith(
      `Set catalog is up to date (${String(SET_CATALOG.length)} sets, ${String(
        SET_CATALOG.filter((entry) => entry.selfHosted).length,
      )} self-hosted).`,
    );
  });

  it("--check fails on drift and writes nothing", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const harness = makeHarness({
      coverageContent: JSON.stringify({ imageKeys: {} }),
      sets: [],
    });

    const exit = await harness.run({ check: true });

    const error = errorOf(exit);
    expect(error).toBeInstanceOf(SetCatalogStaleError);
    expect(error).toMatchObject({
      _tag: "SetCatalogStaleError",
      added: [],
      changed: [],
    });
    if (error !== null && typeof error === "object" && "removed" in error) {
      expect(error.removed).toHaveLength(SET_CATALOG.length);
    }
    expect(harness.writes).toEqual([]);
    expect(logSpy).not.toHaveBeenCalled();
  });

  it("apply rewrites the committed catalog module when current", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const harness = makeHarness();

    const exit = await harness.run();

    expect(exit._tag).toBe("Success");
    expect(harness.writes).toHaveLength(1);
    expect(harness.writes[0]?.path.replaceAll("\\", "/")).toMatch(
      /packages\/logic\/src\/set-catalog\/catalog\.generated\.ts$/,
    );
    expect(harness.writes[0]?.data).toBe(renderSetCatalogModule(SET_CATALOG));
    expect(logSpy).toHaveBeenCalledWith(expect.stringContaining("no changes."));
  });

  it("apply reports drift and writes the changed catalog", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const trimmed = SET_CATALOG.slice(1);
    const harness = makeHarness({
      coverageContent: coverageFromCatalog(trimmed),
      sets: trimmed.map(setDocFromCatalog),
    });

    const exit = await harness.run();

    expect(exit._tag).toBe("Success");
    expect(harness.writes).toHaveLength(1);
    expect(harness.writes[0]?.data).toBe(renderSetCatalogModule(trimmed));
    expect(logSpy).toHaveBeenCalledWith(expect.stringContaining("1 entry changed."));
  });

  it("warns about retired set ids and excludes them from the catalog", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const retired: SetDoc = {
      cardCount: 30,
      era: "swsh",
      id: "swsh12.5tg",
      liveCode: "SWSH12TG",
      name: "Silver Tempest Trainer Gallery",
      paddingWidth: 2,
      releaseDate: "2022-11-11",
      tcgdexId: "swsh12.5tg",
    };
    const harness = makeHarness({
      coverageContent: JSON.stringify({ imageKeys: {} }),
      sets: [retired],
    });

    const exit = await harness.run();

    expect(exit._tag).toBe("Success");
    expect(harness.writes[0]?.data).toBe(renderSetCatalogModule([]));
    const output = logSpy.mock.calls.map(([line]) => String(line)).join("\n");
    expect(output).toContain("Ignoring 1 retired set id(s): swsh12.5tg");
    expect(output).toContain("Run `pnpm ops prune-retired-sets` to remove their documents.");
  });

  it("fails without writing when the coverage report is not valid JSON", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const harness = makeHarness({ coverageContent: "{not-json" });

    const exit = await harness.run();

    const error = errorOf(exit);
    expect(error).toBeInstanceOf(CoverageLoadError);
    expect(error).toMatchObject({
      _tag: "CoverageLoadError",
      source: "coverage.json",
    });
    expect(harness.writes).toEqual([]);
    expect(logSpy).not.toHaveBeenCalled();
  });

  it("does not write when listing Firestore sets fails", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const harness = makeHarness({
      setsFailure: Effect.fail(
        new FirestoreDecodeError({
          collection: "sets",
          docId: "sv08",
          issue: "broken",
          operation: "setCatalog.listAll",
        }),
      ),
    });

    const exit = await harness.run();

    expect(exit._tag).toBe("Failure");
    expect(harness.writes).toEqual([]);
    expect(logSpy).not.toHaveBeenCalled();
  });

  it("error handler writes to stderr and sets a failing exit code", async () => {
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    process.exitCode = undefined;

    await Effect.runPromise(
      handleSetCatalogError(
        new SetCatalogStaleError({ added: ["sv99"], changed: [], removed: [] }),
      ),
    );

    expect(stderrSpy).toHaveBeenCalledWith(expect.stringContaining("Set catalog is stale"));
    expect(process.exitCode).toBe(1);
  });
});
