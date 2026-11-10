import { describe, expect, it } from "vitest";

import { makeCardNormalizerPipeline } from "../pipeline.js";

describe("card-normalizer pipeline input query", () => {
  it("reads from the tcgdex source (both card and set rows)", () => {
    const query = makeCardNormalizerPipeline().inputQuery({});
    expect(query.source).toBe("tcgdex");
  });

  it("requests enough rows to cover a full catalog refresh without truncation", () => {
    // The TransformerBQReader defaults to LIMIT 100. A new set can be ~300
    // cards, a new series ~1000 rows, and a full TCGdex refresh (every set
    // re-served after an upstream rename) reached 20,758 rows on 2026-10-02.
    // The reader orders `ingested_at DESC` and the watermark moves to the
    // newest row read, so anything past the limit is silently never projected
    // — the exact coverage gap this pipeline exists to fix.
    const query = makeCardNormalizerPipeline().inputQuery({});
    expect(query.limit).toBeGreaterThanOrEqual(25000);
  });
});
