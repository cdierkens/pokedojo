import { CardRepository } from "@pokedojo/logic";
import { Effect, Layer, Option } from "effect";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { FetchDecklistResult } from "../lib/meta-bq.js";

import {
  auditKataCommand,
  DEFAULT_GLOB,
  handleAuditKataError,
  runAuditKata,
  symbolFor,
  tierFor,
} from "./audit-kata.js";
import { parseCommandArgs } from "./test-cli.js";

const EMPTY_DECKLISTS: FetchDecklistResult = {
  decklists: [],
  latestIngest: null,
  rowsFetched: 0,
  tournamentCount: 0,
};

const makeRepositoryLayer = () => {
  const repo = CardRepository.of({
    getAllSets: () => Effect.die("unexpected getAllSets"),
    getAllStandardCardNames: () => Effect.succeed(["Pikachu"]),
    getCard: () => Effect.die("unexpected getCard"),
    getCardsByName: () => Effect.die("unexpected getCardsByName"),
    getSetByLiveCode: () => Effect.die("unexpected getSetByLiveCode"),
    getStandardPrintsByName: () => Effect.succeed([]),
  });
  return Layer.succeed(CardRepository, repo);
};

const ORIGINAL_EXIT_CODE = process.exitCode;
const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { force: true, recursive: true });
  process.exitCode = ORIGINAL_EXIT_CODE;
  vi.restoreAllMocks();
});

describe("ops audit-kata", () => {
  it("parses the optional glob and options", async () => {
    expect(await parseCommandArgs(auditKataCommand, [])).toEqual({
      glob: Option.none(),
      json: false,
      window: 90,
    });
    expect(
      await parseCommandArgs(auditKataCommand, ["katas/rules-*", "--json", "-w", "30"]),
    ).toEqual({
      glob: Option.some("katas/rules-*"),
      json: true,
      window: 30,
    });
  });

  it("classifies meta tiers and symbols at the boundaries", () => {
    expect(tierFor(0)).toBe("none");
    expect(tierFor(1.99)).toBe("low");
    expect(tierFor(2)).toBe("medium");
    expect(tierFor(9.99)).toBe("medium");
    expect(tierFor(10)).toBe("high");
    expect(symbolFor("high")).toBe("✓");
    expect(symbolFor("medium")).toBe("•");
    expect(symbolFor("low")).toBe("⚠");
    expect(symbolFor("none")).toBe("✗");
  });

  it("fails before reading data when no kata files match", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchDecklists = vi.fn(() => Promise.resolve(EMPTY_DECKLISTS));
    process.exitCode = undefined;

    await Effect.runPromise(
      runAuditKata(
        { glob: Option.some("definitely/no/matches/*.ts"), json: false, window: 90 },
        { fetchDecklists },
      ).pipe(Effect.provide(makeRepositoryLayer())),
    );

    expect(errorSpy).toHaveBeenCalledWith("No kata files matched: definitely/no/matches/*.ts");
    expect(fetchDecklists).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it("emits JSON findings for matched kata files", async () => {
    const dir = mkdtempSync(join(tmpdir(), "audit-kata-"));
    tempDirs.push(dir);
    writeFileSync(join(dir, "rules-abilities.ts"), "Play Pikachu early and often.\n");
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});

    await Effect.runPromise(
      runAuditKata(
        { glob: Option.some(`${dir}/*.ts`), json: true, window: 30 },
        { fetchDecklists: () => Promise.resolve(EMPTY_DECKLISTS) },
      ).pipe(Effect.provide(makeRepositoryLayer())),
    );

    expect(logSpy).toHaveBeenCalledTimes(1);
    const raw = logSpy.mock.calls[0]?.[0];
    expect(typeof raw).toBe("string");
    if (typeof raw === "string") {
      const output: unknown = JSON.parse(raw);
      expect(output).toMatchObject({
        reports: [
          {
            findings: [
              {
                matchedPrintRef: null,
                metaInclusionPct: 0,
                metaTier: "none",
                name: "Pikachu",
                printCount: 0,
                stale: false,
                tournamentAppearances: 0,
              },
            ],
            warnings: [],
          },
        ],
        totalDecklists: 0,
        windowDays: 30,
      });
    }
  });

  it("propagates decklist fetch failures with an explicit error", async () => {
    const dir = mkdtempSync(join(tmpdir(), "audit-kata-"));
    tempDirs.push(dir);
    writeFileSync(join(dir, "rules-failure.ts"), "Play Pikachu early.\n");

    const exit = await Effect.runPromiseExit(
      runAuditKata(
        { glob: Option.some(`${dir}/*.ts`), json: false, window: 90 },
        { fetchDecklists: () => Promise.reject(new Error("bigquery unavailable")) },
      ).pipe(Effect.provide(makeRepositoryLayer())),
    );

    expect(exit._tag).toBe("Failure");
    if (exit._tag !== "Failure" || exit.cause._tag !== "Fail") return;
    expect(exit.cause.error).toBeInstanceOf(Error);
    if (exit.cause.error instanceof Error) {
      expect(exit.cause.error.message).toContain(
        "Failed to fetch decklists: Error: bigquery unavailable",
      );
    }
  });

  it("error handler reports the failure and sets a failing exit code", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    process.exitCode = undefined;

    await Effect.runPromise(handleAuditKataError(new Error("Failed to fetch decklists")));

    expect(errorSpy).toHaveBeenCalledWith("Error: Failed to fetch decklists");
    expect(process.exitCode).toBe(1);
  });

  it("uses the full kata glob by default", () => {
    expect(DEFAULT_GLOB).toBe("packages/db/src/seed/katas/*.ts");
  });
});
