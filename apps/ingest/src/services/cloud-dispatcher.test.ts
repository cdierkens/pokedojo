import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { SOURCE_TO_QUEUE_KEY } from "./cloud-dispatcher.js";

// Every source registered in main.ts must map to a queue, or dispatch fails at runtime.
const registeredSources = (): string[] => {
  const main = readFileSync(fileURLToPath(new URL("../main.ts", import.meta.url)), "utf8");
  const block = /makeSourceRegistry\(\{([\s\S]*?)\n\s{4}\}\)/.exec(main)?.[1] ?? "";
  return [...block.matchAll(/^\s{6}"?([a-z-]+)"?:\s*make/gm)].map((m) => m[1]);
};

describe("SOURCE_TO_QUEUE_KEY", () => {
  it("covers every source registered in main.ts", () => {
    const sources = registeredSources();
    expect(sources.length).toBeGreaterThan(10);
    const missing = sources.filter((name) => !(name in SOURCE_TO_QUEUE_KEY));
    expect(missing).toEqual([]);
  });
});
