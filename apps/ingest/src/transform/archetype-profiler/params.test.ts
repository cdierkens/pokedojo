import * as S from "effect/Schema";
import { describe, expect, it } from "vitest";

import { ArchetypeProfilerParamsSchema, deriveFormatStart } from "./params.js";

describe("ArchetypeProfilerParamsSchema", () => {
  it("defaults to the distinct-list floor", () => {
    const decoded = S.decodeUnknownSync(ArchetypeProfilerParamsSchema)({});

    expect(decoded.minDistinctLists).toBe(10);
    expect("minWeightedLists" in decoded).toBe(false);
  });

  it("derives format starts from 2026 live codes", () => {
    expect(deriveFormatStart("ASC-POR-CRI")).toBe("2026-01-30");
    expect(deriveFormatStart("POR-CRI-PBL")).toBe("2026-03-27");
    expect(deriveFormatStart("CRI-PBL-30C")).toBe("2026-05-22");
    expect(deriveFormatStart("PBL-30C")).toBe("2026-07-17");
    expect(deriveFormatStart("30C" )).toBe("2026-09-16");
  });
});
