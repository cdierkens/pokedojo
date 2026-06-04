import { describe, expect, it } from "vitest";

import { sqlString } from "./sql-string.js";

describe("sqlString", () => {
  it("returns NULL for null input", () => {
    expect(sqlString(null)).toBe("NULL");
  });

  it("wraps simple strings in single quotes", () => {
    expect(sqlString("hello")).toBe("'hello'");
  });

  it("escapes single quotes", () => {
    expect(sqlString("it's")).toBe("'it\\'s'");
  });

  it("escapes newline characters (LF)", () => {
    expect(sqlString("line1\nline2")).toBe("'line1\\nline2'");
  });

  it("escapes carriage return characters (CR)", () => {
    expect(sqlString("line1\rline2")).toBe("'line1\\rline2'");
  });

  it("escapes tab characters", () => {
    expect(sqlString("col1\tcol2")).toBe("'col1\\tcol2'");
  });

  it("escapes backslashes", () => {
    expect(sqlString("path\\to\\file")).toBe("'path\\\\to\\\\file'");
  });

  it("handles JSON metadata with embedded newlines", () => {
    const meta = JSON.stringify({ body: "Hello\nWorld" });
    // JSON.stringify produces: {"body":"Hello\nWorld"}
    // sqlString must escape the \n so BQ SQL parser doesn't see a raw newline
    const result = sqlString(meta);
    expect(result).not.toContain("\n");
    expect(result).toContain("\\n");
  });

  it("handles complex reddit-style content with multiple control chars", () => {
    const content = "Hi folks,\nI went 3-0\tat my locals.\r\nHere's my list:";
    const result = sqlString(content);
    expect(result).not.toMatch(/[\n\r\t]/);
  });
});
