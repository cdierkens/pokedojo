import { Schema as S } from "effect";
import { describe, expect, it } from "vitest";

import { FormatWindowDocSchema } from "./format-window.js";

const VALID = {
  fetchedAt: "2026-10-22T00:00:00.000Z",
  label: "TEF-30C",
  ruleset: { id: "standard", label: "Standard" },
  sourceUrl: "https://limitlesstcg.com/decks",
};

describe("FormatWindowDocSchema", () => {
  it("decodes a format window document", () => {
    expect(S.decodeUnknownSync(FormatWindowDocSchema)(VALID)).toEqual(VALID);
  });

  it("canonicalises a known ruleset id and label", () => {
    expect(
      S.decodeUnknownSync(FormatWindowDocSchema)({
        ...VALID,
        ruleset: { id: " Standard ", label: "Custom" },
      }),
    ).toMatchObject({ ruleset: { id: "standard", label: "Standard" } });
  });

  it("rejects a non-BASE-LATEST label", () => {
    expect(() => S.decodeUnknownSync(FormatWindowDocSchema)({ ...VALID, label: "" })).toThrow();
    expect(() => S.decodeUnknownSync(FormatWindowDocSchema)({ ...VALID, label: "standard" })).toThrow();
  });

  it("rejects a non-instant fetchedAt", () => {
    expect(() => S.decodeUnknownSync(FormatWindowDocSchema)({ ...VALID, fetchedAt: "yesterday" })).toThrow();
    expect(() =>
      S.decodeUnknownSync(FormatWindowDocSchema)({ ...VALID, fetchedAt: "2026-02-30T00:00:00.000Z" }),
    ).toThrow();
  });

  it("rejects a blank source URL", () => {
    expect(() => S.decodeUnknownSync(FormatWindowDocSchema)({ ...VALID, sourceUrl: "" })).toThrow();
  });
});
