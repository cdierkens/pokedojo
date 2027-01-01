import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const ROOT = join(import.meta.dirname, "..", "..");
const SCRIPT = join(ROOT, "scripts", "smoke-web-build.sh");

const SERVER_SOURCE = `
const http = require("node:http");
const fs = require("node:fs");
const mode = process.env.STUB_MODE || "success";
const pidFile = process.env.STUB_PID_FILE;
if (pidFile) fs.writeFileSync(pidFile, String(process.pid));
console.error("stub-server-log");
if (mode === "exit") {
  process.exit(1);
}
if (mode === "ignore-term") {
  process.on("SIGTERM", () => {});
}
if (mode === "hang") {
  setInterval(() => {}, 1000);
} else {
  const server = http.createServer((req, res) => {
    const factsFile = process.env.STUB_FACTS_FILE;
    if (factsFile) {
      fs.writeFileSync(factsFile, JSON.stringify({
        method: req.method,
        url: req.url,
        cwd: process.cwd(),
        nodeEnv: process.env.NODE_ENV,
      }));
    }
    if (req.method !== "GET" || req.url !== "/privacy") {
      res.statusCode = 404;
      res.end("not found");
      return;
    }
    if (mode === "404") {
      res.statusCode = 404;
      res.end("not found");
      return;
    }
    if (mode === "wrong-body") {
      res.setHeader("Content-Security-Policy", "default-src 'self'");
      res.end("Nope");
      return;
    }
    if (mode === "missing-csp") {
      res.end("Privacy notice");
      return;
    }
    if (mode === "wrong-csp") {
      res.setHeader("Content-Security-Policy", "default-src *");
      res.end("Privacy notice");
      return;
    }
    res.setHeader("Content-Security-Policy", "default-src 'self'; frame-src 'none'");
    res.end("Privacy notice");
  });
  server.listen(Number(process.env.PORT), "127.0.0.1", () => {
    if (mode === "signal-parent-term") {
      process.kill(process.ppid, "SIGTERM");
    } else if (mode === "signal-parent-int") {
      process.kill(process.ppid, "SIGINT");
    }
  });
}
`;

interface Fixture {
  factsFile: string;
  outDir: string;
  pidFile: string;
  root: string;
  tmpDir: string;
}

interface FixtureOptions {
  includeBuild?: boolean;
  includeServer?: boolean;
}

interface RunOptions {
  args?: string[];
  env?: Record<string, string>;
  timeoutMs?: number;
}

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) {
      const pidFile = join(dir, "pid");
      if (existsSync(pidFile)) {
        spawnSync("kill", ["-9", readFileSync(pidFile, "utf8").trim()]);
      }
      rmSync(dir, { force: true, recursive: true });
    }
  }
});

const freePort = (): number => {
  const result = spawnSync(
    "node",
    [
      "-e",
      "const net=require('node:net');const s=net.createServer();s.listen(0,'127.0.0.1',()=>{console.log(s.address().port);s.close();});",
    ],
    { encoding: "utf8" },
  );
  expect(result.status).toBe(0);
  return Number(result.stdout.trim());
};

const createFixture = (options: FixtureOptions = {}): Fixture => {
  const root = mkdtempSync(join(tmpdir(), "smoke-web-build-"));
  tempDirs.push(root);
  const outDir = join(root, "out");
  const tmpDir = join(root, "tmp");
  mkdirSync(join(outDir, "build", "server"), { recursive: true });
  mkdirSync(tmpDir, { recursive: true });
  if (options.includeServer !== false) {
    writeFileSync(join(outDir, "server.js"), SERVER_SOURCE);
  }
  if (options.includeBuild !== false) {
    writeFileSync(join(outDir, "build", "server", "index.js"), "export {};\n");
  }
  return {
    factsFile: join(root, "facts.json"),
    outDir,
    pidFile: join(root, "pid"),
    root,
    tmpDir,
  };
};

const runSmoke = (fixture: Fixture, options: RunOptions = {}) => {
  const port = freePort();
  const result = spawnSync("bash", [SCRIPT, ...(options.args ?? [fixture.outDir])], {
    encoding: "utf8",
    env: {
      ...process.env,
      SMOKE_PORT: String(port),
      SMOKE_STARTUP_TIMEOUT_SECONDS: "5",
      STUB_FACTS_FILE: fixture.factsFile,
      STUB_MODE: "success",
      STUB_PID_FILE: fixture.pidFile,
      TMPDIR: fixture.tmpDir,
      ...options.env,
    },
    timeout: options.timeoutMs ?? 10_000,
  });
  return { port, result };
};

const expectCleanup = async (fixture: Fixture): Promise<void> => {
  expect(readdirSync(fixture.tmpDir)).toEqual([]);
  if (!existsSync(fixture.pidFile)) return;
  const pid = Number(readFileSync(fixture.pidFile, "utf8"));
  await vi.waitFor(
    () => {
      expect(() => process.kill(pid, 0)).toThrow(/ESRCH/);
    },
    { interval: 25, timeout: 2_000 },
  );
};

describe("smoke-web-build.sh", () => {
  it("smokes GET /privacy in production mode from the output directory and cleans up", async () => {
    const fixture = createFixture();

    const { result } = runSmoke(fixture);

    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).not.toContain("stub-server-log");
    expect(result.stderr).not.toContain("stub-server-log");
    const facts: unknown = JSON.parse(readFileSync(fixture.factsFile, "utf8"));
    expect(facts).toEqual({
      cwd: realpathSync(fixture.outDir),
      method: "GET",
      nodeEnv: "production",
      url: "/privacy",
    });
    await expectCleanup(fixture);
  });

  it("fails when /privacy returns 404 and prints the server log", async () => {
    const fixture = createFixture();

    const { result } = runSmoke(fixture, { env: { STUB_MODE: "404" } });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("stub-server-log");
    expect(result.stderr).toContain("Expected HTTP 200");
    await expectCleanup(fixture);
  });

  it("fails when the response body lacks Privacy notice and prints the server log", async () => {
    const fixture = createFixture();

    const { result } = runSmoke(fixture, { env: { STUB_MODE: "wrong-body" } });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("stub-server-log");
    expect(result.stderr).toContain("Privacy notice");
    await expectCleanup(fixture);
  });

  it("fails when the CSP header is missing and prints the server log", async () => {
    const fixture = createFixture();

    const { result } = runSmoke(fixture, { env: { STUB_MODE: "missing-csp" } });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("stub-server-log");
    expect(result.stderr).toContain("Content-Security-Policy");
    await expectCleanup(fixture);
  });

  it("fails when the CSP header lacks default-src 'self' and prints the server log", async () => {
    const fixture = createFixture();

    const { result } = runSmoke(fixture, { env: { STUB_MODE: "wrong-csp" } });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("stub-server-log");
    expect(result.stderr).toContain("Content-Security-Policy");
    await expectCleanup(fixture);
  });

  it("fails before spawning when server.js is missing", async () => {
    const fixture = createFixture({ includeServer: false });

    const { result } = runSmoke(fixture);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Missing server file");
    expect(result.stderr).not.toContain("exited before becoming ready");
    expect(existsSync(fixture.pidFile)).toBe(false);
    await expectCleanup(fixture);
  });

  it("fails before spawning when build/server/index.js is missing", async () => {
    const fixture = createFixture({ includeBuild: false });

    const { result } = runSmoke(fixture);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Missing build server entry");
    expect(result.stderr).not.toContain("exited before becoming ready");
    expect(existsSync(fixture.pidFile)).toBe(false);
    await expectCleanup(fixture);
  });

  it("fails promptly with the server log when the server exits early", async () => {
    const fixture = createFixture();

    const { result } = runSmoke(fixture, { env: { STUB_MODE: "exit" } });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("stub-server-log");
    expect(result.stderr).toContain("exited before becoming ready");
    await expectCleanup(fixture);
  });

  it("times out when the server never listens and terminates the child", async () => {
    const fixture = createFixture();

    const { result } = runSmoke(fixture, {
      env: {
        SMOKE_STARTUP_TIMEOUT_SECONDS: "1",
        STUB_MODE: "hang",
      },
    });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("stub-server-log");
    expect(result.stderr).toContain("Timed out");
    await expectCleanup(fixture);
  });

  it("exits 2 with usage when given zero or two arguments", async () => {
    const fixture = createFixture();

    const noArgs = runSmoke(fixture, { args: [] });
    const twoArgs = runSmoke(fixture, { args: [fixture.outDir, "extra"] });

    for (const { result } of [noArgs, twoArgs]) {
      expect(result.status).toBe(2);
      expect(result.stderr).toContain("Usage: scripts/smoke-web-build.sh <web-out-dir>");
    }
    await expectCleanup(fixture);
  });

  it("bounds cleanup and terminates a SIGTERM-ignoring server", async () => {
    const fixture = createFixture();
    const startedAt = Date.now();

    const { result } = runSmoke(fixture, {
      env: { STUB_MODE: "ignore-term" },
      timeoutMs: 5_000,
    });

    expect(result.status, result.stderr).toBe(0);
    expect(Date.now() - startedAt).toBeLessThan(4_500);
    await expectCleanup(fixture);
  });

  it("exits 143 and cleans up when sent SIGTERM", async () => {
    const fixture = createFixture();

    const { result } = runSmoke(fixture, { env: { STUB_MODE: "signal-parent-term" } });

    expect(result.status).toBe(143);
    await expectCleanup(fixture);
  });

  it("exits 130 and cleans up when sent SIGINT", async () => {
    const fixture = createFixture();

    const { result } = runSmoke(fixture, { env: { STUB_MODE: "signal-parent-int" } });

    expect(result.status).toBe(130);
    await expectCleanup(fixture);
  });
});
