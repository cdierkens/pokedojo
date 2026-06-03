import { describe, expect, it } from "vitest";

import { GlossaryNotFoundError, GlossaryQueries } from "./glossary.js";

describe("GlossaryQueries interface", () => {
  it("GlossaryQueries tag is defined", () => {
    expect(GlossaryQueries.key).toBe("@pokedojo/GlossaryQueries");
  });

  it("GlossaryNotFoundError has correct tag", () => {
    const err = new GlossaryNotFoundError("test-id");
    expect(err._tag).toBe("GlossaryNotFoundError");
    expect(err.id).toBe("test-id");
  });

  it("GlossaryNotFoundError toString includes id", () => {
    const err = new GlossaryNotFoundError("gusting");
    expect(err.toString()).toBe('GlossaryNotFoundError(id="gusting")');
  });
});
