import type { SetCatalogQueryError, SetDoc } from "@pokedojo/db";
import type { RetiredSet } from "@pokedojo/logic";

import { FileSystem, HttpClient, HttpClientResponse } from "@effect/platform";
import { FirestoreDecodeError, SetCatalogQueries } from "@pokedojo/db";
import { Effect, Layer, Option } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";

import { UpstreamSetsError } from "../lib/upstream-sets.js";
import {
  handlePruneRetiredSetsError,
  MAX_PRUNE,
  PruneBlockedError,
  pruneRetiredSetsCommand,
  PruneWriteError,
  PruneWriter,
  runPruneRetiredSets,
} from "./prune-retired-sets.js";
import { parseCommandArgs } from "./test-cli.js";

const OLD_SET: SetDoc = {
  cardCount: 30,
  era: "swsh",
  id: "swsh12.5tg",
  liveCode: "SWSH12TG",
  name: "Silver Tempest Trainer Gallery",
  paddingWidth: 2,
  releaseDate: "2022-11-11",
  tcgdexId: "swsh12.5tg",
};

const CURRENT_SET: SetDoc = {
  cardCount: 195,
  era: "sv",
  id: "sv08",
  liveCode: "SSP",
  name: "Surging Sparks",
  paddingWidth: 3,
  releaseDate: "2024-11-08",
  tcgdexId: "sv08",
};

const UPSTREAM_SETS = [
  { id: "sv08", name: "Surging Sparks" },
  { id: "swsh12tg", name: "Silver Tempest Trainer Gallery" },
];

interface HttpFixture {
  readonly detail?: Record<string, { official?: null | string; status?: number; }>;
  readonly sets?: readonly { id: string; name: string }[];
}

const makeHttpClient = (fixture: HttpFixture = {}) =>
  HttpClient.make((request, url) => {
    if (url.pathname === "/v2/en/sets") {
      return Effect.succeed(
        HttpClientResponse.fromWeb(
          request,
          new Response(JSON.stringify(fixture.sets ?? UPSTREAM_SETS), {
            headers: { "content-type": "application/json" },
            status: 200,
          }),
        ),
      );
    }
    const setId = decodeURIComponent(url.pathname.replace("/v2/en/sets/", ""));
    const detail = fixture.detail?.[setId] ?? { official: "SWSH12TG" };
    return Effect.succeed(
      HttpClientResponse.fromWeb(
        request,
        new Response(
          JSON.stringify(
            detail.official === null
              ? {}
              : { abbreviation: { official: detail.official ?? "SWSH12TG" } },
          ),
          {
            headers: { "content-type": "application/json" },
            status: detail.status ?? 200,
          },
        ),
      ),
    );
  });

const makeHarness = (options: {
  deleteFailure?: PruneWriteError;
  deleteResult?: { cards: number; setDocExisted: boolean };
  detail?: HttpFixture["detail"];
  fileContent?: string;
  sets?: readonly SetDoc[];
  setsFailure?: Effect.Effect<readonly SetDoc[], SetCatalogQueryError>;
  upstreamSets?: readonly { id: string; name: string }[];
} = {}) => {
  const deleted: RetiredSet[] = [];
  const queries = Layer.succeed(SetCatalogQueries, {
    listAll: () =>
      options.setsFailure ?? Effect.succeed(options.sets ?? [OLD_SET, CURRENT_SET]),
  });
  const writer = Layer.succeed(PruneWriter, {
    deleteSetAndCards: (set: RetiredSet) => {
      deleted.push(set);
      return options.deleteFailure === undefined
        ? Effect.succeed(options.deleteResult ?? { cards: 4, setDocExisted: true })
        : Effect.fail(options.deleteFailure);
    },
  });
  const httpClient = Layer.succeed(HttpClient.HttpClient, makeHttpClient({
    detail: options.detail,
    sets: options.upstreamSets,
  }));
  const fileSystem = Layer.succeed(
    FileSystem.FileSystem,
    FileSystem.makeNoop({
      readFileString: () => Effect.succeed(options.fileContent ?? JSON.stringify(UPSTREAM_SETS)),
    }),
  );
  const layers = Layer.mergeAll(queries, writer, httpClient, fileSystem);
  const run = (args: {
    confirm?: boolean;
    force?: boolean;
    set?: readonly string[];
    upstreamSets?: Option.Option<string>;
  } = {}) =>
    Effect.runPromiseExit(
      runPruneRetiredSets({
        confirm: args.confirm ?? false,
        force: args.force ?? false,
        set: args.set ?? [],
        upstreamSets: args.upstreamSets ?? Option.none(),
      }).pipe(Effect.provide(layers)),
    );
  return { deleted, run };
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

describe("ops prune-retired-sets", () => {
  it("parses defaults and repeatable --set with flags", async () => {
    const defaults = await parseCommandArgs(pruneRetiredSetsCommand, []);
    expect(defaults).toEqual({
      confirm: false,
      force: false,
      set: [],
      upstreamSets: Option.none(),
    });

    const explicit = await parseCommandArgs(pruneRetiredSetsCommand, [
      "--confirm",
      "--force",
      "--set",
      "swsh12.5tg",
      "--set",
      "swsh9.5tg",
      "--upstream-sets",
      "sets.json",
    ]);
    expect(explicit).toEqual({
      confirm: true,
      force: true,
      set: ["swsh12.5tg", "swsh9.5tg"],
      upstreamSets: Option.some("sets.json"),
    });
  });

  it("stops without writing when nothing is retired", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const harness = makeHarness({ sets: [CURRENT_SET] });

    const exit = await harness.run({ confirm: true, set: ["sv08"] });

    expect(exit._tag).toBe("Success");
    expect(harness.deleted).toEqual([]);
    expect(logSpy).toHaveBeenCalledWith(
      "No retired set ids: all 1 Firestore sets are still served upstream.",
    );
  });

  it("refuses to guess an unknown --set id and writes nothing", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const harness = makeHarness();

    const exit = await harness.run({ confirm: true, set: ["sv08"] });

    expect(errorOf(exit)).toMatchObject({
      _tag: "PruneBlockedError",
      reason: "--set sv08 is not a retired id in this plan; refusing to guess.",
    });
    expect(harness.deleted).toEqual([]);
    expect(logSpy).not.toHaveBeenCalled();
  });

  it("requires --set when --confirm is passed", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const harness = makeHarness();

    const exit = await harness.run({ confirm: true });

    expect(errorOf(exit)).toMatchObject({
      _tag: "PruneBlockedError",
      reason: "--confirm requires at least one --set <tcgdexId>; name the ids to delete.",
    });
    expect(harness.deleted).toEqual([]);
    expect(logSpy).not.toHaveBeenCalled();
  });

  it(`refuses to prune more than ${String(MAX_PRUNE)} sets`, async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const manySets: SetDoc[] = Array.from({ length: MAX_PRUNE + 1 }, (_, i) => ({
      ...OLD_SET,
      id: `retired-${String(i)}`,
      liveCode: `R${String(i)}`,
      name: `Retired ${String(i)}`,
      tcgdexId: `retired-${String(i)}`,
    }));
    const harness = makeHarness({
      sets: [...manySets, CURRENT_SET],
      upstreamSets: [{ id: "sv08", name: "Surging Sparks" }],
    });

    const exit = await harness.run();

    expect(errorOf(exit)).toMatchObject({
      _tag: "PruneBlockedError",
      reason: `refusing to prune ${String(MAX_PRUNE + 1)} sets (limit ${String(MAX_PRUNE)}). Check the upstream set list before deleting the read model.`,
    });
    expect(harness.deleted).toEqual([]);
    expect(logSpy).not.toHaveBeenCalled();
  });

  it("dry-run reports the plan and deletes nothing", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const harness = makeHarness();

    const exit = await harness.run();

    expect(exit._tag).toBe("Success");
    expect(harness.deleted).toEqual([]);
    expect(logSpy).toHaveBeenCalledWith(
      expect.stringContaining("Dry run: nothing deleted. Re-run with --confirm --set <id>"),
    );
    expect(logSpy.mock.calls.map(([line]) => String(line)).join("\n")).toContain(
      "swsh12.5tg  SWSH12TG  Silver Tempest Trainer Gallery → swsh12tg (30 cards) — replacement verified",
    );
  });

  it("blocks --confirm when the replacement Live code is not verified", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const harness = makeHarness({ detail: { swsh12tg: { official: "OTHER" } } });

    const exit = await harness.run({ confirm: true, set: ["swsh12.5tg"] });

    expect(errorOf(exit)).toMatchObject({
      _tag: "PruneBlockedError",
      reason:
        "1 selected set(s) have no verified replacement upstream (swsh12.5tg). Verify the rename by hand, then re-run with --force.",
    });
    expect(harness.deleted).toEqual([]);
    expect(logSpy).toHaveBeenCalled();
  });

  it("deletes a verified set on --confirm", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const harness = makeHarness({ deleteResult: { cards: 4, setDocExisted: true } });

    const exit = await harness.run({ confirm: true, set: ["swsh12.5tg"] });

    expect(exit._tag).toBe("Success");
    expect(harness.deleted).toEqual([
      {
        docId: "swsh12.5tg",
        liveCode: "SWSH12TG",
        name: "Silver Tempest Trainer Gallery",
        setId: "swsh12.5tg",
        successorId: "swsh12tg",
      },
    ]);
    const output = logSpy.mock.calls.map(([line]) => String(line)).join("\n");
    expect(output).toContain("Deleted sets/swsh12.5tg and 4 card(s).");
    expect(output).toContain("Pruned 1 set(s).");
  });

  it("--force deletes when the replacement Live code is unverified", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const harness = makeHarness({ detail: { swsh12tg: { official: "OTHER" } } });

    const exit = await harness.run({
      confirm: true,
      force: true,
      set: ["swsh12.5tg"],
    });

    expect(exit._tag).toBe("Success");
    expect(harness.deleted).toHaveLength(1);
    expect(harness.deleted[0]?.setId).toBe("swsh12.5tg");
  });

  it("stops on a write failure and does not delete later sets", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const secondRetired: SetDoc = {
      ...OLD_SET,
      id: "retired-b",
      liveCode: "SWSH12TG",
      name: "Silver Tempest Trainer Gallery",
      tcgdexId: "retired-b",
    };
    const harness = makeHarness({
      deleteFailure: new PruneWriteError({ cause: new Error("permission denied"), setId: "retired-a" }),
      sets: [
        { ...OLD_SET, id: "retired-a", tcgdexId: "retired-a" },
        secondRetired,
        CURRENT_SET,
      ],
    });

    const exit = await harness.run({
      confirm: true,
      force: true,
      set: ["retired-a", "retired-b"],
    });

    expect(errorOf(exit)).toMatchObject({
      _tag: "PruneWriteError",
      setId: "retired-a",
    });
    expect(harness.deleted.map((set) => set.setId)).toEqual(["retired-a"]);
  });

  it.each([
    ["an empty list", "[]"],
    ["invalid JSON", "{not-json"],
    ["schema-mismatched rows", JSON.stringify([{ id: 123, name: "Bad" }])],
  ])("refuses to write when the upstream set list is %s", async (_label, content) => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const harness = makeHarness({ fileContent: content });

    const exit = await harness.run({ upstreamSets: Option.some("sets.json") });

    expect(errorOf(exit)).toMatchObject({ _tag: "UpstreamSetsError" });
    expect(errorOf(exit)).toBeInstanceOf(UpstreamSetsError);
    expect(harness.deleted).toEqual([]);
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
    expect(harness.deleted).toEqual([]);
    expect(logSpy).not.toHaveBeenCalled();
  });

  it("error handler writes to stderr and sets a failing exit code", async () => {
    const stderrSpy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    process.exitCode = undefined;

    await Effect.runPromise(
      handlePruneRetiredSetsError(new PruneBlockedError({ reason: "blocked" })),
    );

    expect(stderrSpy).toHaveBeenCalledWith("blocked\n");
    expect(process.exitCode).toBe(1);
  });
});
