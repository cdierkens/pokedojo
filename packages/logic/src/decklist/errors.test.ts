import { describe, expect, it } from "vitest";

import { InvalidDecklistError } from "./errors.js";

describe("InvalidDecklistError", () => {
  it("exposes its tag, errors, and message", () => {
    const error = new InvalidDecklistError({
      errors: [
        {
          _tag: "DecklistParseError",
          line: 2,
          message: "Card line appears before a section header.",
          rawLine: "4 Exeggcute SVI 1",
        },
      ],
      message: "Line 2: Card line appears before a section header. (4 Exeggcute SVI 1)",
    });

    expect(error._tag).toBe("InvalidDecklistError");
    expect(error.errors).toHaveLength(1);
    expect(error.message).toBe("Line 2: Card line appears before a section header. (4 Exeggcute SVI 1)");
  });
});
