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
    "reads missing tracked files from the index and skips symlinks without reading targets",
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
      expect(output).toContain("1 skipped");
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

  it(
    "skips binary extensions and NUL content without letting either reach detectors",
    () => {
      const repo = makeRepo();
      const keyHeader = ["-----BEGIN", "RSA", "PRIVATE KEY-----"].join(" ");
      writeFileSync(join(repo, "notes.png"), `${keyHeader}\nSECRET-PNG\n-----END RSA PRIVATE KEY-----`, "utf8");
      writeFileSync(join(repo, "nul.txt"), `${keyHeader}\nSECRET-NUL\0\n-----END RSA PRIVATE KEY-----`, "utf8");
      trackAll(repo);

      const result = runScan(repo);
      const output = `${result.stdout}${result.stderr}`;

      expect(result.status).toBe(0);
      expect(output).toContain("2 skipped");
      expect(output).not.toContain("SECRET-PNG");
      expect(output).not.toContain("SECRET-NUL");
    },
    30_000,
  );

  it(
    "flags oversized scannable files and cookie jars named .jar",
    () => {
      const repo = makeRepo();
      const fixtures = join(repo, "fixtures");
      mkdirSync(fixtures, { recursive: true });
      writeFileSync(join(fixtures, "big.har"), Buffer.alloc(10_000_001, "a"));
      writeFileSync(
        join(fixtures, "cookies.jar"),
        "# Netscape HTTP Cookie File\n#HttpOnly_.example.com\tTRUE\t/\tTRUE\t1999999999\tsession\tjar-secret",
        "utf8",
      );
      trackAll(repo);

      const result = runScan(repo);
      const output = `${result.stdout}${result.stderr}`;

      expect(result.status).toBe(1);
      expect(output).toContain("fixtures/big.har: oversized tracked file not scanned");
      expect(output).toContain("fixtures/cookies.jar: browser cookie jar (1 cookies)");
      expect(output).not.toContain("jar-secret");
    },
    30_000,
  );

  it(
    "fails closed when git cannot list tracked files",
    () => {
      const dir = mkdtempSync(join(tmpdir(), "pokedojo-scan-nogit-"));
      temps.push(dir);

      const result = runScan(dir);
      const output = `${result.stdout}${result.stderr}`;

      expect(result.status).toBe(1);
      expect(output).toContain("git command failed; cannot scan tracked files.");
      expect(output).not.toContain("Browser context scan passed");
    },
    30_000,
  );

  it(
    "scans from the repo root when invoked from a subdirectory",
    () => {
      const repo = makeRepo();
      const subdir = join(repo, "apps/ingest");
      mkdirSync(join(subdir, "browser-contexts"), { recursive: true });
      writeFileSync(join(subdir, "browser-contexts/capture.json"), "{}", "utf8");
      trackAll(repo);

      const result = runScan(subdir);
      const output = `${result.stdout}${result.stderr}`;

      expect(result.status).toBe(1);
      expect(output).toContain("apps/ingest/browser-contexts/capture.json: browser context path");
    },
    30_000,
  );

  it(
    "blocks a staged browser context even when the working-tree copy is replaced",
    () => {
      const repo = makeRepo();
      writeFileSync(
        join(repo, "capture.json"),
        JSON.stringify({ cookies: [{ domain: "example.com", name: "session", value: "STAGED-SECRET-VALUE" }] }),
        "utf8",
      );
      trackAll(repo);
      writeFileSync(join(repo, "capture.json"), "{}", "utf8");

      const result = runScan(repo);
      const output = `${result.stdout}${result.stderr}`;

      expect(result.status).toBe(1);
      expect(output).toContain("capture.json: browser storage state (1 cookies, 0 origins)");
      expect(output).not.toContain("STAGED-SECRET-VALUE");
    },
    30_000,
  );
});
