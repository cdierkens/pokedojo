import { describe, expect, it } from "vitest";

import { toRecord, toRecordFromJson, toRecordOrNull } from "./record.js";

describe("toRecord", () => {
  it("accepts objects as shallow copies", () => {
    const input = { a: 1 };
    const result = toRecord(input);
    expect(result).toEqual({ a: 1 });
    expect(result).not.toBe(input);
  });

  it("rejects non-records", () => {
    expect(toRecord(null)).toEqual({});
    expect(toRecord(undefined)).toEqual({});
    expect(toRecord(1)).toEqual({});
    expect(toRecord("x")).toEqual({});
    expect(toRecord([1, 2])).toEqual({});
    expect(toRecordOrNull(null)).toBeNull();
    expect(toRecordOrNull(undefined)).toBeNull();
    expect(toRecordOrNull(1)).toBeNull();
    expect(toRecordOrNull("x")).toBeNull();
    expect(toRecordOrNull([1, 2])).toBeNull();
    expect(toRecordOrNull({ a: 1 })).toEqual({ a: 1 });
  });
});

describe("toRecordFromJson", () => {
  it("parses JSON objects", () => {
    expect(toRecordFromJson('{"a":1,"b":{"c":2}}')).toEqual({ a: 1, b: { c: 2 } });
    expect(toRecordFromJson({ a: 1 })).toEqual({ a: 1 });
  });

  it("rejects arrays, primitives, malformed JSON, and nullish values", () => {
    expect(toRecordFromJson("[1,2]")).toBeNull();
    expect(toRecordFromJson([1, 2])).toBeNull();
    expect(toRecordFromJson('"hello"')).toBeNull();
    expect(toRecordFromJson("42")).toBeNull();
    expect(toRecordFromJson("null")).toBeNull();
    expect(toRecordFromJson("{bad")).toBeNull();
    expect(toRecordFromJson(null)).toBeNull();
    expect(toRecordFromJson(undefined)).toBeNull();
  });
});
