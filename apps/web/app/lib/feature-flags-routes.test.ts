// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROUTES_DIR = join(import.meta.dirname, "..", "routes");

const EXPECTED_FLAGGED_ROUTES: Readonly<Record<string, string>> = {
  "academy.$guide.$chapter.tsx": "academy",
  "academy.$guide._index.tsx": "academy",
  "academy._index.tsx": "academy",
  "academy.glossary.tsx": "academy",
  "account_.tracker.tsx": "tracker-sync",
  "api.battle-logs.ts": "tracker-sync",
  "dojo.$beltSlug.$kataSlug.tsx": "dojo",
  "dojo.$beltSlug._index.tsx": "dojo",
  "dojo.$beltSlug.gym-leader.tsx": "dojo",
  "dojo._index.tsx": "dojo",
  "gyms.$gymSlug.$scenarioSlug.tsx": "dojo",
  "gyms._index.tsx": "dojo",
  "toolbelt.card-search.tsx": "card-search",
  "toolbelt.deck-audit.tsx": "deck-radar",
  "toolbelt.workshop.inbox-decklist.tsx": "tracker-sync",
  "toolbelt.workshop.inbox.tsx": "tracker-sync",
};

const handlerPattern = /\bexport\s+(?:async\s+function|const)\s+(action|loader)\b/g;
const requireFlagPattern = /requireFlag\(\s*["']([^"']+)["']\s*,\s*request\s*\)/g;
const isEnabledPattern = /isEnabled\(\s*["']([^"']+)["']\s*,\s*request\s*\)/g;

describe("feature flag route inventory", () => {
  it("gates every exported loader and action on every flagged route", () => {
    const violations: string[] = [];
    for (const [file, expectedFlag] of Object.entries(EXPECTED_FLAGGED_ROUTES)) {
      const source = readFileSync(join(ROUTES_DIR, file), "utf8");
      const handlers = [...source.matchAll(handlerPattern)].map((match) => match[1]);
      const flags = [...source.matchAll(requireFlagPattern)].map((match) => match[1]);
      if (handlers.length === 0) {
        violations.push(`${file}: expected exported loader/action handlers`);
        continue;
      }
      if (flags.length < handlers.length) {
        violations.push(`${file}: ${String(handlers.length)} handler(s) but ${String(flags.length)} requireFlag call(s)`);
      }
      for (const flag of flags) {
        if (flag !== expectedFlag) {
          violations.push(`${file}: expected flag ${expectedFlag}, found ${flag ?? "unknown"}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it("gates card-search API handlers with the card-search flag", () => {
    for (const file of ["api.card-search.ts", "api.card-names.ts"]) {
      const source = readFileSync(join(ROUTES_DIR, file), "utf8");
      const handlers = [...source.matchAll(handlerPattern)].map((match) => match[1]);
      const flags = [...source.matchAll(isEnabledPattern)].map((match) => match[1]);
      expect(handlers.length, `${file} should export handlers`).toBeGreaterThan(0);
      expect(flags.length, `${file} should gate each handler`).toBeGreaterThanOrEqual(handlers.length);
      expect(flags.every((flag) => flag === "card-search"), `${file} flag`).toBe(true);
    }
  });
});
