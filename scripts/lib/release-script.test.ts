import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..", "..");
const RELEASE = join(ROOT, "scripts", "release.sh");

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

function localTags(repo: string): string[] {
  const raw = git(["tag", "--list"], repo);
  return raw === "" ? [] : raw.split("\n");
}

function makeFixture() {
  const root = mkdtempSync(join(tmpdir(), "release-script-"));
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

function remoteTags(origin: string): string[] {
  const raw = git(["ls-remote", "--tags", origin], origin);
  return raw === "" ? [] : raw.split("\n");
}

function runGit(args: string[], cwd: string) {
  return spawnSync("git", args, { cwd, encoding: "utf8", env: GIT_ENV });
}

function runRelease(args: string[], cwd: string) {
  return spawnSync("bash", [RELEASE, ...args], { cwd, encoding: "utf8", env: GIT_ENV });
}

function tagOnOrigin(fixture: ReturnType<typeof makeFixture>, tag: string): void {
  git(["tag", tag, fixture.head], fixture.repo);
  git(["push", "origin", `refs/tags/${tag}`], fixture.repo);
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) rmSync(dir, { force: true, recursive: true });
  }
});

describe("release.sh", () => {
  it("refuses a non-main branch", () => {
    const fixture = makeFixture();
    git(["checkout", "-b", "feature"], fixture.repo);

    const result = runRelease(["v1.2.3"], fixture.repo);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("release requires branch main");
    expect(localTags(fixture.repo)).toEqual([]);
    expect(remoteTags(fixture.origin)).toEqual([]);
  });

  it("refuses a dirty working tree", () => {
    const fixture = makeFixture();
    writeFileSync(join(fixture.repo, "README.md"), "changed\n");

    const result = runRelease(["patch"], fixture.repo);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("release requires a clean working tree");
    expect(localTags(fixture.repo)).toEqual([]);
    expect(remoteTags(fixture.origin)).toEqual([]);
  });

  it("refuses stale local main behind origin/main", () => {
    const fixture = makeFixture();
    const other = cloneFixture(fixture.origin, fixture.root, "other");
    writeFileSync(join(other, "remote.txt"), "remote\n");
    git(["add", "remote.txt"], other);
    git(["commit", "-m", "remote"], other);
    git(["push", "origin", "main"], other);

    const result = runRelease(["patch"], fixture.repo);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("HEAD does not match origin/main:");
    expect(localTags(fixture.repo)).toEqual([]);
    expect(remoteTags(fixture.origin)).toEqual([]);
  });

  it("refuses local main ahead of origin/main", () => {
    const fixture = makeFixture();
    writeFileSync(join(fixture.repo, "ahead.txt"), "ahead\n");
    git(["add", "ahead.txt"], fixture.repo);
    git(["commit", "-m", "ahead"], fixture.repo);

    const result = runRelease(["patch"], fixture.repo);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("HEAD does not match origin/main:");
    expect(localTags(fixture.repo)).toEqual([]);
    expect(remoteTags(fixture.origin)).toEqual([]);
  });

  it("refuses a failed fetch or missing origin", () => {
    const fixture = makeFixture();
    git(["remote", "remove", "origin"], fixture.repo);

    const result = runRelease(["v1.2.3"], fixture.repo);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("failed to fetch origin:");
    expect(localTags(fixture.repo)).toEqual([]);
    expect(result.stdout).not.toContain("Release tag");
  });

  it("refuses an existing local tag", () => {
    const fixture = makeFixture();
    git(["tag", "v1.2.3", fixture.head], fixture.repo);

    const result = runRelease(["v1.2.3"], fixture.repo);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("tag already exists locally: v1.2.3");
    expect(localTags(fixture.repo)).toContain("v1.2.3");
    expect(remoteTags(fixture.origin)).toEqual([]);
  });

  it("refuses an existing remote tag", () => {
    const fixture = makeFixture();
    const other = cloneFixture(fixture.origin, fixture.root, "other");
    git(["tag", "v1.2.3", fixture.head], other);
    git(["push", "origin", "refs/tags/v1.2.3"], other);
    const remoteBefore = remoteTags(fixture.origin);

    const result = runRelease(["v1.2.3"], fixture.repo);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("tag already exists on origin: v1.2.3");
    expect(remoteTags(fixture.origin)).toEqual(remoteBefore);
  });

  it("pushes an explicit vX.Y.Z tag for clean main equal origin/main", () => {
    const fixture = makeFixture();

    const result = runRelease(["v1.2.3"], fixture.repo);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain(`Release tag v1.2.3 pushed for ${fixture.head}.`);
    expect(localTags(fixture.repo)).toEqual(["v1.2.3"]);
    expect(git(["rev-parse", "refs/tags/v1.2.3"], fixture.repo)).toBe(fixture.head);
    expect(remoteTags(fixture.origin)).toEqual([`${fixture.head}\trefs/tags/v1.2.3`]);
  });

  it("computes patch, minor, and major bumps from origin/main tags", () => {
    for (const { bump, expected } of [
      { bump: "patch", expected: "v1.2.4" },
      { bump: "minor", expected: "v1.3.0" },
      { bump: "major", expected: "v2.0.0" },
    ]) {
      const fixture = makeFixture();
      tagOnOrigin(fixture, "v1.2.3");

      const result = runRelease([bump], fixture.repo);

      expect(result.status, bump).toBe(0);
      expect(result.stdout, bump).toContain(`Release tag ${expected} pushed for ${fixture.head}.`);
      expect(git(["rev-parse", `refs/tags/${expected}`], fixture.repo), bump).toBe(fixture.head);
      expect(remoteTags(fixture.origin), bump).toContain(`${fixture.head}\trefs/tags/${expected}`);
    }
  });

  it("defaults to a patch bump when no argument is given", () => {
    const fixture = makeFixture();
    tagOnOrigin(fixture, "v1.2.3");

    const result = runRelease([], fixture.repo);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain(`Release tag v1.2.4 pushed for ${fixture.head}.`);
    expect(remoteTags(fixture.origin)).toContain(`${fixture.head}\trefs/tags/v1.2.4`);
  });

  it("rejects invalid bump and tag arguments without creating tags", () => {
    const fixture = makeFixture();
    for (const args of [["bogus"], ["v1.2"], ["v1.02.3"], [""], ["patch", "extra"]]) {
      const label = JSON.stringify(args);
      const result = runRelease(args, fixture.repo);
      expect(result.status, label).toBe(1);
      expect(result.stderr, label).toContain("Usage: pnpm release [patch|minor|major|vX.Y.Z]");
      expect(localTags(fixture.repo), label).toEqual([]);
      expect(remoteTags(fixture.origin), label).toEqual([]);
    }
  });

  it("fails closed when the latest matching tag is not valid vX.Y.Z", () => {
    const fixture = makeFixture();
    tagOnOrigin(fixture, "v1.2.3");
    const advanced = commitAndPush(fixture.repo, "advanced.txt", "advanced\n");
    git(["tag", "v1.2.4-rc1", advanced], fixture.repo);
    git(["push", "origin", "refs/tags/v1.2.4-rc1"], fixture.repo);

    const result = runRelease(["patch"], fixture.repo);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("latest release tag is not valid vX.Y.Z: v1.2.4-rc1");
    expect(localTags(fixture.repo).sort()).toEqual(["v1.2.3", "v1.2.4-rc1"]);
    expect(remoteTags(fixture.origin).length).toBe(2);
  });

  it("ignores arbitrary non-release tags when computing the next version", () => {
    const fixture = makeFixture();
    tagOnOrigin(fixture, "v1.2.3");
    const advanced = commitAndPush(fixture.repo, "advanced.txt", "advanced\n");
    git(["tag", "9.9.9", advanced], fixture.repo);
    git(["push", "origin", "refs/tags/9.9.9"], fixture.repo);

    const result = runRelease(["patch"], fixture.repo);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain(`Release tag v1.2.4 pushed for ${advanced}.`);
    expect(remoteTags(fixture.origin)).toContain(`${advanced}\trefs/tags/v1.2.4`);
  });

  it("deletes the local tag if the push fails", () => {
    const fixture = makeFixture();
    const hook = join(fixture.origin, "hooks", "pre-receive");
    writeFileSync(hook, "#!/bin/sh\necho reject tags >&2\nexit 1\n");
    chmodSync(hook, 0o755);

    const result = runRelease(["v1.2.3"], fixture.repo);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("failed to push tag v1.2.3");
    expect(localTags(fixture.repo)).not.toContain("v1.2.3");
    expect(remoteTags(fixture.origin)).toEqual([]);
  });
});
