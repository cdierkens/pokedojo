import { readdir, readFile } from "node:fs/promises";
import * as path from "node:path";
import { describe, expect, it } from "vitest";

const WEB_DIR = path.resolve(import.meta.dirname, "..", "..");
const SKIP_DIRS = new Set([".react-router", ".turbo", "build", "node_modules"]);
// Static, side-effect, and dynamic forms of the deep specifier.
const DEEP_IMPORT = /(?:from\s*|import\s*\(?\s*)["']@pokedojo\/logic\/src\//;
const SELF = path.resolve(import.meta.dirname, "logic-imports.test.ts");

// Guards the @pokedojo/logic package seam: web must depend on the barrel,
// never on the package's internal file layout.
describe("@pokedojo/logic imports", () => {
  it("only import from the package root", async () => {
    const entries = await readdir(WEB_DIR, { recursive: true, withFileTypes: true });
    const sourceFiles = entries
      .filter((entry) => entry.isFile() && /\.(ts|tsx)$/.test(entry.name))
      .map((entry) => path.join(entry.parentPath, entry.name))
      .filter((file) => file !== SELF)
      .filter((file) => !path.relative(WEB_DIR, file).split(path.sep).some((seg) => SKIP_DIRS.has(seg)));

    const offenders: string[] = [];
    for (const file of sourceFiles) {
      const source = await readFile(file, "utf8");
      if (DEEP_IMPORT.test(source)) {
        offenders.push(path.relative(WEB_DIR, file));
      }
    }

    expect(offenders).toEqual([]);
  });
});
