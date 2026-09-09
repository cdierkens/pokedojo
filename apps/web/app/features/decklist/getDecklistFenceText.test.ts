import { createElement } from "react";
import { describe, expect, it } from "vitest";

import { getDecklistFenceText } from "./getDecklistFenceText";

describe("getDecklistFenceText", () => {
  it("extracts the raw text from a decklist fence", () => {
    const code = createElement(
      "code",
      { className: "language-decklist lang-decklist" },
      "Pokémon: 1\n1 Pikachu SVI 25",
    );
    expect(getDecklistFenceText(code)).toBe("Pokémon: 1\n1 Pikachu SVI 25");
  });

  it("extracts the raw text when only the language-* class is present", () => {
    const code = createElement("code", { className: "language-decklist" }, "1 Pikachu SVI 25");
    expect(getDecklistFenceText(code)).toBe("1 Pikachu SVI 25");
  });

  it("returns null for an ordinary code fence", () => {
    const code = createElement("code", { className: "language-ts" }, "const x = 1");
    expect(getDecklistFenceText(code)).toBeNull();
  });

  it("returns null for a non-element child", () => {
    expect(getDecklistFenceText("plain text")).toBeNull();
  });

  it("returns null for an element without a string child", () => {
    const code = createElement("code", { className: "lang-decklist" });
    expect(getDecklistFenceText(code)).toBeNull();
  });
});
