import { readdir, readFile } from "node:fs/promises";
import * as path from "node:path";
import { describe, expect, it } from "vitest";

const APP_DIR = path.resolve(import.meta.dirname, "..");
const DEEP_IMPORT = /from\s+["']@pokedojo\/logic\/src\//;

// Guards the @pokedojo/logic package seam: web must depend on the barrel,
// never on the package's internal file layout.
describe("@pokedojo/logic imports", () => {
  it("only import from the package root", async () => {
    const entries = await readdir(APP_DIR, { recursive: true, withFileTypes: true });
    const sourceFiles = entries
      .filter((entry) => entry.isFile() && /\.(ts|tsx)$/.test(entry.name))
      .map((entry) => path.join(entry.parentPath, entry.name))
      .filter((file) => !file.endsWith("logic-imports.test.ts"));

    const offenders: string[] = [];
    for (const file of sourceFiles) {
      const source = await readFile(file, "utf8");
      if (DEEP_IMPORT.test(source)) {
        offenders.push(path.relative(APP_DIR, file));
      }
    }

    expect(offenders).toEqual([]);
  });
});
