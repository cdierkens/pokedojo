import { describe, expect, it } from "vitest";

import type { SetCatalogEntry } from "./types.js";

import { renderSetCatalogModule } from "./render.js";

const SSP: SetCatalogEntry = {
  cardCount: 252,
  era: "sv",
  liveCode: "SSP",
  name: "Surging Sparks",
  paddingWidth: 3,
  releaseDate: "2024-11-08",
  selfHosted: true,
  tcgdexId: "sv08",
};

const BASE: SetCatalogEntry = {
  cardCount: 165,
  era: "base",
  liveCode: "BS",
  name: "Base Set",
  paddingWidth: 3,
  releaseDate: null,
  selfHosted: false,
  tcgdexId: "base1",
};

describe("renderSetCatalogModule", () => {
  it("is deterministic regardless of input order", () => {
    expect(renderSetCatalogModule([SSP, BASE])).toBe(renderSetCatalogModule([BASE, SSP]));
  });

  it("sorts entries by liveCode and emits every field", () => {
    const out = renderSetCatalogModule([SSP, BASE]);
    expect(out.indexOf('liveCode: "BS"')).toBeLessThan(out.indexOf('liveCode: "SSP"'));
    expect(out).toContain('cardCount: 252');
    expect(out).toContain('era: "sv"');
    expect(out).toContain('name: "Surging Sparks"');
    expect(out).toContain('paddingWidth: 3');
    expect(out).toContain('releaseDate: "2024-11-08"');
    expect(out).toContain('releaseDate: null');
    expect(out).toContain('selfHosted: true');
    expect(out).toContain('selfHosted: false');
    expect(out).toContain('tcgdexId: "sv08"');
  });

  it("escapes names safely as JSON string literals", () => {
    const out = renderSetCatalogModule([{ ...SSP, name: 'Champion\'s "Path"' }]);
    expect(out).toContain('name: "Champion\'s \\"Path\\""');
  });

  it("marks the file as generated and names the regeneration command", () => {
    const out = renderSetCatalogModule([SSP]);
    expect(out).toMatch(/^\/\/ GENERATED FILE/);
    expect(out).toContain("pnpm ops set-catalog");
    expect(out).toContain("export const SET_CATALOG");
    expect(out.endsWith("\n")).toBe(true);
  });
});
