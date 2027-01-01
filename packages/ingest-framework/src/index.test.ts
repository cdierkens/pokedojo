import { describe, expect, it } from "vitest";

import {
  BatchLoaderLive,
  latestRawItems,
  rawItemsTableFromEnv,
  SourceMutexLive,
} from "./index.js";

describe("ingest-framework root exports", () => {
  it("exports the live layers and raw-items helpers from the package root", () => {
    expect(typeof BatchLoaderLive).toBe("function");
    expect(typeof SourceMutexLive).toBe("function");
    expect(typeof latestRawItems).toBe("function");
    expect(typeof rawItemsTableFromEnv).toBe("function");

    const table = rawItemsTableFromEnv();
    expect(typeof table.dataset).toBe("string");
    expect(typeof table.table).toBe("string");
  });
});
