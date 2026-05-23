import { describe, expect, it } from "vitest";

import {
  buildCardDocId,
  buildTcgdexCardId,
  LIVE_TO_TCGDEX,
  TCGDEX_TO_LIVE,
  ZERO_PADDED_SETS,
} from "./set-mapping.js";

describe("set-mapping", () => {
  describe("LIVE_TO_TCGDEX", () => {
    it("maps SV era codes correctly", () => {
      expect(LIVE_TO_TCGDEX.SVI).toBe("sv01");
      expect(LIVE_TO_TCGDEX.PAL).toBe("sv02");
      expect(LIVE_TO_TCGDEX.SSP).toBe("sv08");
    });

    it("maps SWSH era codes correctly", () => {
      expect(LIVE_TO_TCGDEX.SSH).toBe("swsh01");
      expect(LIVE_TO_TCGDEX.SIT).toBe("swsh12");
      expect(LIVE_TO_TCGDEX.CRZ).toBe("swsh12.5");
    });

    it("maps Mega Evolution era codes", () => {
      expect(LIVE_TO_TCGDEX.MEG).toBe("me01");
      expect(LIVE_TO_TCGDEX.POR).toBe("me03");
    });
  });

  describe("TCGDEX_TO_LIVE", () => {
    it("reverses the mapping", () => {
      expect(TCGDEX_TO_LIVE.sv01).toBe("SVI");
      expect(TCGDEX_TO_LIVE.swsh01).toBe("SSH");
      expect(TCGDEX_TO_LIVE.me01).toBe("MEG");
    });

    it("excludes aliases (SVALT, PR)", () => {
      // "sve" should map to SVE, not SVALT
      expect(TCGDEX_TO_LIVE.sve).toBe("SVE");
      // "svp" should map to SVP, not PR
      expect(TCGDEX_TO_LIVE.svp).toBe("SVP");
    });
  });

  describe("buildTcgdexCardId", () => {
    it("zero-pads SV era sets", () => {
      expect(buildTcgdexCardId("sv01", 76)).toBe("sv01-076");
      expect(buildTcgdexCardId("sv08", 1)).toBe("sv08-001");
    });

    it("zero-pads SWSH 9-12 sets", () => {
      expect(buildTcgdexCardId("swsh09", 5)).toBe("swsh09-005");
      expect(buildTcgdexCardId("swsh12.5", 12)).toBe("swsh12.5-012");
    });

    it("does NOT pad SWSH 1-8 sets", () => {
      expect(buildTcgdexCardId("swsh01", 58)).toBe("swsh01-58");
      expect(buildTcgdexCardId("swsh08", 5)).toBe("swsh08-5");
    });
  });

  describe("buildCardDocId", () => {
    it("builds canonical doc ID", () => {
      expect(buildCardDocId("SSP", 76)).toBe("SSP-76");
      expect(buildCardDocId("SVI", 1)).toBe("SVI-1");
    });
  });

  describe("ZERO_PADDED_SETS", () => {
    it("includes all SV sets", () => {
      expect(ZERO_PADDED_SETS.has("sv01")).toBe(true);
      expect(ZERO_PADDED_SETS.has("sv10")).toBe(true);
    });

    it("includes SWSH 9-12 but not 1-8", () => {
      expect(ZERO_PADDED_SETS.has("swsh09")).toBe(true);
      expect(ZERO_PADDED_SETS.has("swsh01")).toBe(false);
      expect(ZERO_PADDED_SETS.has("swsh08")).toBe(false);
    });
  });
});
