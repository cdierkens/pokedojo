import { describe, expect, it } from "vitest";

import { slugify } from "./slugify.js";

describe("slugify", () => {
  it("separates apostrophes by default", () => {
    expect(slugify("Cynthia's Garchomp")).toBe("cynthia-s-garchomp");
    expect(slugify("Cynthia’s Garchomp")).toBe("cynthia-s-garchomp");
    expect(slugify("Farfetch'd")).toBe("farfetch-d");
    expect(slugify("A  B")).toBe("a-b");
  });

  it("strips apostrophes when configured", () => {
    expect(slugify("Boss's Orders", { apostrophes: "strip" })).toBe("bosss-orders");
    expect(slugify("Boss’d", { apostrophes: "strip" })).toBe("bossd");
    expect(slugify("Iono'd", { apostrophes: "strip" })).toBe("ionod");
    expect(slugify("team rocket's mewtwo deck", { apostrophes: "strip" })).toBe("team-rockets-mewtwo-deck");
    expect(slugify("Farfetch'd", { apostrophes: "strip" })).toBe("farfetchd");
  });

  it("normalizes unicode and edge cases", () => {
    expect(slugify("Pokémon — Dragon’s Den!")).toBe("pok-mon-dragon-s-den");
    expect(slugify("")).toBe("");
    expect(slugify(" --!!-- ")).toBe("");
    expect(slugify("--Hello, World!!--")).toBe("hello-world");
    expect(slugify("Cynthia's Garchomp")).toBe(slugify("Cynthia’s Garchomp"));
    expect(slugify("Cynthia's Garchomp", { apostrophes: "strip" })).toBe(
      slugify("Cynthia’s Garchomp", { apostrophes: "strip" }),
    );
  });
});
