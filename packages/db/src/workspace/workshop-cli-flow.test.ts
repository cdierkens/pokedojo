import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import * as FileSystem from "@effect/platform/FileSystem";
import { Effect } from "effect";
import { spawnSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const repoRoot = `${process.cwd()}/../..`;
const workspaceRoot = `${repoRoot}/.agent-scratch/workshop-cli-flow`;
const deckV1 = "Pokémon: 1\n1 Slowking SCR 58\n";
const deckV2 = "Pokémon: 1\n2 Slowking SCR 58\n";
const gameLog = "Setup\ncdierkens's Turn\n";

async function cleanWorkspace(): Promise<void> {
  await Effect.runPromise(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const exists = yield* fs.exists(workspaceRoot);
      if (exists) yield* fs.remove(workspaceRoot, { recursive: true });
    }).pipe(Effect.provide(NodeFileSystem.layer)),
  );
}

function outputId(output: string, key: string): string {
  const match = new RegExp(`${key}=([^\\s]+)`).exec(output);
  expect(match).not.toBeNull();
  return match?.[1] ?? "";
}

function runOps(args: readonly string[], input = "") {
  const result = spawnSync("pnpm", ["--dir", repoRoot, "ops", ...args], {
    encoding: "utf8",
    env: { ...process.env, POKEDOJO_WORKSPACE_DIR: workspaceRoot },
    input,
  });
  expect(result.status, result.stderr).toBe(0);
  return result.stdout;
}

describe("Workshop CLI flow", () => {
  beforeAll(async () => {
    await cleanWorkspace();
  });

  afterAll(async () => {
    await cleanWorkspace();
  });

  it("saves v1, saves v2, forks, saves a game, and lists it", () => {
    const saveV1 = runOps(
      ["deck", "save", "--paste", "--name", "Test Deck", "--change-note", "v1"],
      deckV1,
    );
    const deckId = outputId(saveV1, "deckId");
    const version1Id = outputId(saveV1, "versionId");

    const saveV2 = runOps(
      ["deck", "save", "--paste", "--name", "Test Deck", "--change-note", "v2"],
      deckV2,
    );
    const version2Id = outputId(saveV2, "versionId");

    const fork = runOps(["deck", "fork", deckId, "--name", "Forked Deck"]);
    const forkDeckId = outputId(fork, "deckId");

    const game = runOps(["game", "save", "--deck", deckId, "--paste"], gameLog);
    const gameId = outputId(game, "gameId");

    const versions = runOps(["deck", "version", "list", deckId]);
    const games = runOps(["game", "list", "--deck", deckId]);
    const forked = runOps(["deck", "show", forkDeckId]);

    expect(versions).toContain(version1Id);
    expect(versions).toContain(version2Id);
    expect(games).toContain(gameId);
    expect(games).toContain(version2Id);
    expect(games).toContain("Unknown opponent");
    expect(forked).toContain("parentDeckId:");
    expect(forked).toContain(deckV2.trim());
  }, 60_000);

  it("handles deck save format defaults and overrides", () => {
    const standardSave = runOps(
      ["deck", "save", "--paste", "--name", "Format Default Deck"],
      deckV1,
    );
    const standardDeckId = outputId(standardSave, "deckId");
    expect(runOps(["deck", "show", standardDeckId])).toContain("format: standard");

    const expandedSave = runOps(
      ["deck", "save", "--paste", "--name", "Format Override Deck", "--format", "expanded"],
      deckV1,
    );
    const expandedDeckId = outputId(expandedSave, "deckId");
    expect(runOps(["deck", "show", expandedDeckId])).toContain("format: expanded");

    runOps(
      ["deck", "save", "--paste", "--name", "Format Default Deck", "--format", "expanded"],
      deckV2,
    );
    expect(runOps(["deck", "show", standardDeckId])).toContain("format: expanded");

    runOps(["deck", "save", "--paste", "--name", "Format Default Deck"], deckV1);
    expect(runOps(["deck", "show", standardDeckId])).toContain("format: expanded");
  }, 60_000);

  it("uses explicit, parsed, then fallback opponent names when saving games", () => {
    const save = runOps(
      ["deck", "save", "--paste", "--name", "Opponent Deck"],
      deckV1,
    );
    const deckId = outputId(save, "deckId");

    runOps(
      ["game", "save", "--deck", deckId, "--paste", "--opponent", "ManualOpp"],
      "Setup\ncdierkens's Turn\n",
    );
    runOps(
      ["game", "save", "--deck", deckId, "--paste"],
      "Setup\nRival chose heads for the opening coin flip.\nRival decided to go first.\n",
    );
    runOps(
      ["game", "save", "--deck", deckId, "--paste"],
      "Setup\ncdierkens's Turn\n",
    );

    const games = runOps(["game", "list", "--deck", deckId]);
    expect(games).toContain("ManualOpp");
    expect(games).toContain("Rival");
    expect(games).toContain("Unknown opponent");
  }, 60_000);

});
