import { describe, expect, it } from "vitest";

import { parseSourceFile } from "./card-image-on-disk.js";

describe("parseSourceFile (modern _en_ folders)", () => {
  it("parses main sv/me files, stripping _std and -N noise", () => {
    expect(parseSourceFile("surging-sparks", "sv8_en_149_std.jpg")).toEqual({ localId: "149", tcgdexId: "sv08" });
    expect(parseSourceFile("scarlet-violet", "sv1_en_068-1.jpg")).toEqual({ localId: "068", tcgdexId: "sv01" });
    expect(parseSourceFile("151", "sv3-5_en_062_std.jpg")).toEqual({ localId: "062", tcgdexId: "sv03.5" });
    expect(parseSourceFile("mega-evolution", "me1_en_105_std.jpg")).toEqual({ localId: "105", tcgdexId: "me01" });
    expect(parseSourceFile("ascended-heroes", "me2-5_en_264_std.jpg")).toEqual({ localId: "264", tcgdexId: "me02.5" });
  });

  it("handles the four override folders", () => {
    expect(parseSourceFile("scarlet-violet-promos", "svbsp_en_063_std.jpg")).toEqual({ localId: "063", tcgdexId: "svp" });
    expect(parseSourceFile("mega-evolution-promos", "mebsp_en_003_std.jpg")).toEqual({ localId: "003", tcgdexId: "mep" });
    expect(parseSourceFile("black-bolt", "zsv10-5_en_071_std.jpg")).toEqual({ localId: "071", tcgdexId: "sv10.5b" });
    expect(parseSourceFile("white-flare", "rsv10-5_en_116_std.jpg")).toEqual({ localId: "116", tcgdexId: "sv10.5w" });
  });

  it("strips variant suffixes in the SVP promos folder", () => {
    expect(parseSourceFile("scarlet-violet-promos", "svbsp_en_125-out.jpg")).toEqual({ localId: "125", tcgdexId: "svp" });
    expect(parseSourceFile("scarlet-violet-promos", "svbsp_en_149_std-1.jpg")).toEqual({ localId: "149", tcgdexId: "svp" });
  });

  it("parses the SVP legacy promo shapes", () => {
    expect(parseSourceFile("scarlet-violet-promos", "en_US-Promo_SV-004-mimikyu_ex.jpg")).toEqual({ localId: "004", tcgdexId: "svp" });
    expect(parseSourceFile("scarlet-violet-promos", "en_US-Promo_SV-SV001-sprigatito.jpg")).toEqual({ localId: "001", tcgdexId: "svp" });
    expect(parseSourceFile("scarlet-violet-promos", "SVP_209_R_EN.png")).toEqual({ localId: "209", tcgdexId: "svp" });
  });

  it("returns null for legacy / non-modern files", () => {
    expect(parseSourceFile("base-set", "charizard-base-set-bs-4.jpg")).toBeNull();
    expect(parseSourceFile("sword-shield", "en_US-SWSH1-004-roserade.jpg")).toBeNull();
    expect(parseSourceFile("miscellaneous", "miscellaneous.ancient-mew-1.jpg")).toBeNull();
  });
});
