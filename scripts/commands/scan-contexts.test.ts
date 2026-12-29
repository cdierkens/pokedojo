import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const TSX = join(REPO_ROOT, "node_modules", ".bin", "tsx");
const CLI = join(REPO_ROOT, "scripts", "cli.ts");
const temps: string[] = [];

const makeRepo = (): string => {
  const parent = mkdtempSync(join(tmpdir(), "pokedojo-scan-"));
  temps.push(parent);
  const repo = join(parent, "repo");
  mkdirSync(repo);
  execFileSync("git", ["init", "-q"], { cwd: repo });
  return repo;
};

const trackAll = (repo: string): void => {
  execFileSync("git", ["add", "-A"], { cwd: repo });
};

const runScan = (repo: string) =>
  spawnSync(TSX, [CLI, "scan-contexts"], {
    cwd: repo,
    encoding: "utf8",
    env: { ...process.env, NODE_NO_WARNINGS: "1" },
  });

afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { force: true, recursive: true });
});

describe("scan-contexts command", () => {
  it(
    "blocks binary and NUL-containing files under protected paths without printing their contents",
    () => {
      const repo = makeRepo();
      const contextDir = join(repo, "apps/ingest/browser-contexts");
      const dataDir = join(repo, "apps/ingest/data/contexts");
      mkdirSync(contextDir, { recursive: true });
      mkdirSync(dataDir, { recursive: true });
      writeFileSync(join(contextDir, "capture.png"), "SECRET-BINARY-VALUE", "utf8");
      writeFileSync(join(dataDir, "Cookies"), "SECRET-NUL-VALUE\0more", "utf8");
      trackAll(repo);

      const result = runScan(repo);
      const output = `${result.stdout}${result.stderr}`;

      expect(result.status).toBe(1);
      expect(output).toContain("apps/ingest/browser-contexts/capture.png: browser context path");
      expect(output).toContain("apps/ingest/data/contexts/Cookies: browser context path");
      expect(output).not.toContain("SECRET-BINARY-VALUE");
      expect(output).not.toContain("SECRET-NUL-VALUE");
    },
    30_000,
  );

  it(
    "skips tracked symlinks and missing files without reading targets or aborting",
    () => {
      const repo = makeRepo();
      const parent = dirname(repo);
      const outside = join(parent, "outside.pem");
      writeFileSync(
        outside,
        `${["-----BEGIN", "RSA", "PRIVATE KEY-----"].join(" ")}\nEXTERNAL-SECRET\n-----END RSA PRIVATE KEY-----`,
        "utf8",
      );
      symlinkSync(outside, join(repo, "link.pem"));
      writeFileSync(join(repo, "notes.txt"), "temporary", "utf8");
      trackAll(repo);
      unlinkSync(join(repo, "notes.txt"));

      const result = runScan(repo);
      const output = `${result.stdout}${result.stderr}`;

      expect(result.status).toBe(0);
      expect(output).toContain("2 skipped");
      expect(output).not.toContain("EXTERNAL-SECRET");
      expect(output).not.toContain("ENOENT");
      expect(output).not.toContain("SystemError");
    },
    30_000,
  );

  it(
    "flags a tracked symlink under a protected context path by path only",
    () => {
      const repo = makeRepo();
      const contextDir = join(repo, "apps/ingest/browser-contexts");
      const parent = dirname(repo);
      const outside = join(parent, "external.json");
      writeFileSync(outside, "EXTERNAL-SECRET-CONTENT", "utf8");
      mkdirSync(contextDir, { recursive: true });
      symlinkSync(outside, join(contextDir, "link.json"));
      trackAll(repo);

      const result = runScan(repo);
      const output = `${result.stdout}${result.stderr}`;

      expect(result.status).toBe(1);
      expect(output).toContain("apps/ingest/browser-contexts/link.json: browser context path");
      expect(output).not.toContain("EXTERNAL-SECRET-CONTENT");
    },
    30_000,
  );
});
