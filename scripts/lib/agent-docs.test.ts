import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..", "..");
const AGENTS = readFileSync(join(ROOT, "AGENTS.md"), "utf8");
const CONTEXT_MAP = readFileSync(join(ROOT, "CONTEXT-MAP.md"), "utf8");
const WEB_PACKAGE = readFileSync(join(ROOT, "apps", "web", "package.json"), "utf8");

describe("agent docs links and versions", () => {
  it("references existing agent-pattern files and custom skill folders", () => {
    const patterns = [...AGENTS.matchAll(/`(agent-patterns\/[A-Za-z0-9._/-]+\.md)`/g)]
      .map((match) => match[1])
      .filter((pattern) => pattern !== undefined);
    expect(patterns.length).toBeGreaterThan(0);
    for (const pattern of patterns) {
      expect(existsSync(join(ROOT, pattern)), `${pattern} is missing`).toBe(true);
    }
    for (const skill of ["ui-engineering", "iterative-ci-fix", "pokedojo-workflow"]) {
      expect(AGENTS).toContain(`\`${skill}\``);
      expect(existsSync(join(ROOT, ".agents", "skills", skill)), `${skill} is missing`).toBe(true);
    }
    expect(AGENTS).not.toContain("agent-patterns/remix-");
    expect(AGENTS).not.toContain("agent-patterns/effect-remix-integration");
  });

  it("describes the web app as React Router v8", () => {
    expect(WEB_PACKAGE).toMatch(/"react-router"\s*:\s*"\^8\./);
    expect(CONTEXT_MAP).toContain("React Router v8 SSR app");
    expect(CONTEXT_MAP).not.toContain("React Router v7");
  });
});
