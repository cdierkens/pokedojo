import { describe, expect, it } from "vitest";

import { makeCardNormalizerPipeline } from "../pipeline.js";

describe("card-normalizer pipeline input query", () => {
  it("reads from the tcgdex source (both card and set rows)", () => {
    const query = makeCardNormalizerPipeline().inputQuery({});
    expect(query.source).toBe("tcgdex");
  });

  it("requests enough rows to cover a full new set without truncation", () => {
    // The TransformerBQReader defaults to LIMIT 100. A new set can be ~300
    // cards, and a new series (e.g. the Mega Evolution series) can land ~1000
    // rows in a single day. If the limit truncates an incremental run, the
    // watermark advances past the dropped rows and they are silently never
    // projected. The pipeline must therefore request a large-enough limit.
    const query = makeCardNormalizerPipeline().inputQuery({});
    expect(query.limit).toBeGreaterThanOrEqual(5000);
  });
});
