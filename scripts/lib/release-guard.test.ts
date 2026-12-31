import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..", "..");
const GUARD = join(ROOT, "scripts", "release-guard.sh");

const GIT_ENV = {
  ...process.env,
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_AUTHOR_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "Test",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
};

const tempDirs: string[] = [];

function cloneFixture(origin: string, root: string, name: string): string {
  const path = join(root, name);
  git(["clone", origin, path], root);
  return path;
}

function commitAndPush(repo: string, file: string, content: string): string {
  writeFileSync(join(repo, file), content);
  git(["add", file], repo);
  git(["commit", "-m", file], repo);
  git(["push", "origin", "main"], repo);
  return git(["rev-parse", "HEAD"], repo);
}

function git(args: string[], cwd: string): string {
  const result = runGit(args, cwd);
  expect(result.status, `git ${args.join(" ")} failed: ${result.stderr}`).toBe(0);
  return result.stdout.trim();
}

function makeFixture() {
  const root = mkdtempSync(join(tmpdir(), "release-guard-"));
  tempDirs.push(root);
  const origin = join(root, "origin.git");
  const repo = join(root, "repo");
  git(["init", "--bare", "--initial-branch=main", origin], root);
  git(["init", "--initial-branch=main", repo], root);
  writeFileSync(join(repo, "README.md"), "initial\n");
  git(["add", "README.md"], repo);
  git(["commit", "-m", "initial"], repo);
  git(["remote", "add", "origin", origin], repo);
  git(["push", "-u", "origin", "main"], repo);
  return { head: git(["rev-parse", "HEAD"], repo), origin, repo, root };
}

function runGit(args: string[], cwd: string) {
  return spawnSync("git", args, { cwd, encoding: "utf8", env: GIT_ENV });
}

function runGuard(args: string[], cwd: string) {
  return spawnSync("bash", [GUARD, ...args], { cwd, encoding: "utf8", env: GIT_ENV });
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) rmSync(dir, { force: true, recursive: true });
  }
});

describe("release-guard.sh", () => {
  it("accepts a vX.Y.Z tag whose commit is a strict ancestor of origin/main and creates no tags", () => {
    const fixture = makeFixture();
    const ancestor = fixture.head;
    commitAndPush(fixture.repo, "second.txt", "second\n");

    const result = runGuard(["v1.2.3", ancestor], fixture.repo);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain("on origin/main");
    expect(git(["tag", "--list"], fixture.repo)).toBe("");
    expect(git(["ls-remote", "--tags", fixture.origin], fixture.repo)).toBe("");
  });

  it("accepts a commit after origin/main advances in another clone", () => {
    const fixture = makeFixture();
    const other = cloneFixture(fixture.origin, fixture.root, "other");
    const advanced = commitAndPush(other, "advanced.txt", "advanced\n");

    const result = runGuard(["v1.2.4", advanced], fixture.repo);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain("on origin/main");
  });

  it("rejects malformed tags", () => {
    const fixture = makeFixture();
    for (const tag of ["v1.02.3", "v01.2.3", "v1.2", "v1.2.3-rc1", "release-1"]) {
      const result = runGuard([tag, fixture.head], fixture.repo);
      expect(result.status, tag).toBe(1);
      expect(result.stderr, tag).toContain("vX.Y.Z");
    }
  });

  it("rejects a tag commit not on origin/main", () => {
    const fixture = makeFixture();
    git(["checkout", "-b", "side"], fixture.repo);
    writeFileSync(join(fixture.repo, "side.txt"), "side\n");
    git(["add", "side.txt"], fixture.repo);
    git(["commit", "-m", "side"], fixture.repo);
    const sideSha = git(["rev-parse", "HEAD"], fixture.repo);

    const result = runGuard(["v9.9.9", sideSha], fixture.repo);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("not an ancestor of origin/main");
  });

  it("fails closed when origin main cannot be fetched", () => {
    const fixture = makeFixture();
    git(["remote", "remove", "origin"], fixture.repo);

    const result = runGuard(["v1.2.3", fixture.head], fixture.repo);

    expect(result.status).toBe(1);
    expect(result.stderr.toLowerCase()).toContain("fetch");
    expect(result.stdout).not.toContain("origin/main");
  });

  it("rejects missing, empty, or wrong argument counts", () => {
    const fixture = makeFixture();
    const cases = [
      [],
      [fixture.head],
      ["v1.2.3", fixture.head, "extra"],
      ["", fixture.head],
      ["v1.2.3", ""],
    ];
    for (const args of cases) {
      const result = runGuard(args, fixture.repo);
      expect(result.status, JSON.stringify(args)).toBe(2);
      expect(result.stderr).toContain("Usage");
    }
  });
});
